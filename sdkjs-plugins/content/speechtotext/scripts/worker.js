// Speech recognition away from the editor thread: model download and storage, voice detection, sherpa-onnx.
importScripts("models.js", "storage.js", "level.js");

var SAMPLE_RATE = 16000;
var ROOT = new URL("../", self.location.href).href;

var engine = null;      // promise of the sherpa-onnx module
var current = null;     // { language, recognizer }
var vad = null;
var level = null;
var download = null;    // AbortController

function fail(code, message) {
	var error = new Error(message || code);
	error.code = code;
	return error;
}

// files of the plugin: fetch() does not open file://, XMLHttpRequest does
function readLocal(path) {
	return new Promise(function(resolve, reject) {
		var xhr = new XMLHttpRequest();
		xhr.open("GET", ROOT + path, true);
		xhr.responseType = "arraybuffer";
		xhr.onload = function() {
			if (xhr.response && xhr.response.byteLength)
				resolve(new Uint8Array(xhr.response));
			else
				reject(new Error("cannot read " + path));
		};
		xhr.onerror = function() { reject(new Error("cannot read " + path)); };
		xhr.send();
	});
}

function writeEngineFile(module, name, data) {
	module.FS_createDataFile("/", name, data, true, true, true);
	return "/" + name;
}

function loadEngine() {
	if (!engine) {
		engine = (async function() {
			var wasm = await readLocal("engine/sherpa-onnx.wasm");
			var vadModel = await readLocal("engine/silero_vad.onnx");
			var module = await new Promise(function(resolve, reject) {
				self.Module = {
					wasmBinary: wasm,
					print: function() {},
					printErr: function(text) { console.warn(text); },
					onAbort: function(reason) { reject(new Error(String(reason))); },
					onRuntimeInitialized: function() { resolve(self.Module); }
				};
				importScripts(ROOT + "engine/sherpa-onnx.js");
			});
			vad = SpeechEngine.createVad(module, {
				sileroVad: {
					model: writeEngineFile(module, "silero_vad.onnx", vadModel),
					threshold: 0.5,
					minSilenceDuration: 0.6,
					minSpeechDuration: 0.25,
					maxSpeechDuration: 20, // shorter limits cut words of people who speak without a pause
					windowSize: 512
				},
				sampleRate: SAMPLE_RATE,
				numThreads: 1,
				provider: "cpu",
				debug: 0,
				bufferSizeInSeconds: 60
			});
			return module;
		})();
		engine.catch(function() { engine = null; });
	}
	return engine;
}

async function isInstalled(language) {
	var files = SPEECH_MODELS[language].files;
	for (var i = 0; i < files.length; i++)
		if (!await ModelStorage.isReady(files[i]))
			return false;
	return true;
}

async function loadLanguage(language) {
	if (current && current.language === language)
		return;
	var module = await loadEngine();
	if (current) {
		current.recognizer.free();
		current = null;
	}
	var model = SPEECH_MODELS[language];
	var paths = [], names = ["tokens.txt"];
	writeEngineFile(module, "tokens.txt", await readLocal(model.tokens));
	try {
		for (var i = 0; i < model.files.length; i++) {
			names.push(model.files[i].name);
			paths.push(writeEngineFile(module, model.files[i].name, await ModelStorage.read(model.files[i])));
		}
		var config = model.config(paths);
		config.tokens = "/tokens.txt";
		config.numThreads = 1;
		config.provider = "cpu";
		config.debug = 0;
		current = {
			language: language,
			recognizer: new SpeechEngine.OfflineRecognizer({
				featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
				modelConfig: config
			}, module)
		};
	} finally {
		// the recognizer has its own copy
		names.forEach(function(name) { try { module.FS_unlink("/" + name); } catch (e) {} });
	}
}

async function sha256(data) {
	var hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
	return Array.from(hash, function(b) { return b.toString(16).padStart(2, "0"); }).join("");
}

async function finishFile(file) {
	postMessage({ type: "checking" });
	if (await sha256(await ModelStorage.read(file)) !== file.sha256) {
		await ModelStorage.remove(file);
		throw fail("damaged");
	}
	await ModelStorage.setReady(file);
}

async function downloadFrom(url, file, signal, onProgress) {
	var index = await ModelStorage.pieces(file);
	var start = index * ModelStorage.PIECE;
	if (start >= file.size)
		return;
	var response = await fetch(url, { signal: signal, cache: "no-store", headers: start ? { "Range": "bytes=" + start + "-" } : {} });
	if (!response.ok)
		throw new Error("HTTP " + response.status);
	// a server without ranges sends the file from the beginning
	var skip = (start && 206 !== response.status) ? start : 0;
	var position = start;
	var piece = new Uint8Array(Math.min(ModelStorage.PIECE, file.size - position));
	var filled = 0;
	var reader = response.body.getReader();
	for (;;) {
		var part = await reader.read();
		if (part.done)
			break;
		var data = part.value;
		if (skip) {
			var cut = Math.min(skip, data.length);
			skip -= cut;
			data = data.subarray(cut);
		}
		if (position + filled + data.length > file.size)
			throw fail("damaged");
		while (data.length) {
			var length = Math.min(data.length, piece.length - filled);
			piece.set(data.subarray(0, length), filled);
			filled += length;
			data = data.subarray(length);
			if (filled === piece.length) {
				await ModelStorage.put(file, index++, piece.buffer);
				position += filled;
				filled = 0;
				piece = new Uint8Array(Math.min(ModelStorage.PIECE, file.size - position));
				if (!piece.length)
					break;
			}
		}
		onProgress(position + filled);
	}
	if (position < file.size)
		throw new Error("connection closed");
}

async function downloadModel(language) {
	var files = SPEECH_MODELS[language].files;
	var total = files.reduce(function(sum, file) { return sum + file.size; }, 0);
	var before = 0, shown = 0;
	download = new AbortController();
	var signal = download.signal;
	try {
		for (var i = 0; i < files.length; i++) {
			var file = files[i];
			if (!await ModelStorage.isReady(file)) {
				for (var attempt = 0; ; ) {
					var stored = await ModelStorage.pieces(file);
					try {
						await downloadFrom(file.urls[attempt % file.urls.length], file, signal, function(done) {
							var now = Date.now();
							if (now - shown > 200) {
								shown = now;
								postMessage({ type: "progress", done: before + done, total: total });
							}
						});
						break;
					} catch (error) {
						if (signal.aborted)
							throw fail("cancelled");
						if (error.code)
							throw error;
						console.warn("speech model download: " + error.message);
						// tries again while the download moves forward
						attempt = (await ModelStorage.pieces(file) > stored) ? 0 : attempt + 1;
						if (attempt >= 3 * file.urls.length)
							throw fail("download", error.message);
						await new Promise(function(resolve) { setTimeout(resolve, 1000 * attempt); });
					}
				}
				await finishFile(file);
			}
			before += file.size;
		}
	} finally {
		download = null;
	}
}

async function importFiles(language, selected) {
	var files = SPEECH_MODELS[language].files;
	for (var i = 0; i < files.length; i++) {
		var file = files[i];
		if (await ModelStorage.isReady(file))
			continue;
		var source = selected.find(function(item) { return item.size === file.size; });
		if (!source)
			throw fail("file");
		postMessage({ type: "checking" });
		var data = await source.arrayBuffer();
		if (await sha256(data) !== file.sha256)
			throw fail("file");
		for (var n = 0; n * ModelStorage.PIECE < file.size; n++)
			await ModelStorage.put(file, n, data.slice(n * ModelStorage.PIECE, (n + 1) * ModelStorage.PIECE));
		await ModelStorage.setReady(file);
	}
}

function recognize(samples) {
	var stream = current.recognizer.createStream();
	try {
		stream.acceptWaveform(SAMPLE_RATE, samples);
		current.recognizer.decode(stream);
		return current.recognizer.getResult(stream).text.trim();
	} finally {
		stream.free();
	}
}

function takeSegments() {
	while (!vad.isEmpty()) {
		var samples = vad.front().samples;
		vad.pop();
		postMessage({ type: "writing" });
		var text = recognize(samples);
		if (text)
			postMessage({ type: "text", text: text, language: current.language });
		postMessage({ type: "listening" });
	}
}

function onSound(event) {
	try {
		if (event.data.end) {
			vad.flush();
			takeSegments();
			vad.reset();
			event.target.close();
			postMessage({ type: "stopped" });
			return;
		}
		var samples = event.data.samples;
		postMessage({ type: "level", value: level.apply(samples) });
		vad.acceptWaveform(samples);
		takeSegments();
	} catch (error) {
		event.target.close();
		postMessage({ type: "error", code: "engine", message: String(error && error.message || error) });
	}
}

var commands = {
	async status(data) {
		var known = [];
		for (var id in SPEECH_MODELS)
			known = known.concat(SPEECH_MODELS[id].files);
		await ModelStorage.removeOthers(known);
		return { installed: await isInstalled(data.language) };
	},
	async download(data) {
		await downloadModel(data.language);
		return { installed: true };
	},
	async import(data) {
		await importFiles(data.language, data.files);
		return { installed: true };
	},
	async remove(data) {
		if (current && current.language === data.language) {
			current.recognizer.free();
			current = null;
		}
		var files = SPEECH_MODELS[data.language].files;
		for (var i = 0; i < files.length; i++)
			await ModelStorage.remove(files[i]);
		return { installed: false };
	},
	async load(data) {
		try {
			await loadLanguage(data.language);
		} catch (error) {
			throw fail("engine", String(error && error.message || error));
		}
		return {};
	},
	async listen(data) {
		vad.reset();
		level = new LevelControl();
		data.input.onmessage = onSound;
		return {};
	}
};

var queue = Promise.resolve();
self.onmessage = function(event) {
	var data = event.data;
	if ("cancel" === data.command) {
		if (download)
			download.abort();
		return;
	}
	queue = queue.then(async function() {
		try {
			postMessage({ type: "reply", id: data.id, result: await commands[data.command](data) });
		} catch (error) {
			postMessage({ type: "reply", id: data.id, error: { code: error.code || "engine", message: String(error.message || error) } });
		}
	});
};
