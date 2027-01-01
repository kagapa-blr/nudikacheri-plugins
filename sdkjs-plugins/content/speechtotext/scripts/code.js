(function(window) {
	"use strict";

	var MB = 1000 * 1000;
	var LANGUAGE_KEY = "nudi-speech-language";

	var elements = {};
	var strings = SPEECH_TEXT.en;
	var worker = null;
	var replies = {};
	var lastId = 0;
	var recording = null;       // { context, stream, node }
	var state = "idle";         // idle, busy, listening, finishing
	var ready = false;
	var onStopped = null;

	function byId(id) { return document.getElementById(id); }

	function text(name, values) {
		return strings[name].replace(/\{(\w+)\}/g, function(match, key) { return values && key in values ? values[key] : match; });
	}

	function language() { return elements.language.value; }

	function modelSize() {
		return Math.round(SPEECH_MODELS[language()].files.reduce(function(sum, file) { return sum + file.size; }, 0) / MB);
	}

	function languageName() { return text("kn" === language() ? "kannada" : "english"); }

	function translate(code) {
		strings = /^kn/i.test(code || "") ? SPEECH_TEXT.kn : SPEECH_TEXT.en;
		document.documentElement.lang = strings === SPEECH_TEXT.kn ? "kn" : "en";
		document.querySelectorAll("[data-text]").forEach(function(element) { element.textContent = text(element.dataset.text); });
	}

	function showStatus(name) { elements.status.textContent = name ? text(name) : ""; }

	function showError(error) {
		var names = { download: "errDownload", file: "errFile", damaged: "errDamaged", micBlocked: "errMicBlocked", micMissing: "errMicMissing", micBusy: "errMicBusy" };
		elements.error.hidden = !error || "cancelled" === error.code;
		if (elements.error.hidden)
			return;
		console.warn("speech to text: " + error.code + " " + error.message);
		elements.error.textContent = text(names[error.code] || "errEngine", {
			message: error.message,
			names: SPEECH_MODELS[language()].files.map(function(file) { return file.name; }).join(", ")
		});
	}

	function setState(value) {
		state = value;
		elements.mic.setAttribute("aria-pressed", String("listening" === value));
		var action = text("listening" === value ? "stop" : "start");
		elements.mic.title = action;
		elements.mic.setAttribute("aria-label", action);
		elements.level.parentNode.style.visibility = "listening" === value ? "" : "hidden";
		elements.mic.disabled = !ready || "busy" === value || "finishing" === value;
		elements.language.disabled = "idle" !== value;
		elements.file.hidden = !ready || "idle" !== value;
		elements.confirm.hidden = true;
		if ("listening" !== value)
			elements.level.style.width = "0";
	}

	function setInstalled(value) {
		ready = value;
		elements.download.hidden = value;
		elements.progress.hidden = true;
		elements.cancel.hidden = true;
		elements.downloadStart.hidden = elements.fromFile.hidden = false;
		var values = { language: languageName(), size: modelSize() };
		elements.downloadTitle.textContent = text("needModelTitle", values);
		elements.downloadText.textContent = text("needModel", values);
		elements.fileText.textContent = text("fileReady", values);
		elements.confirmTitle.textContent = text("confirmTitle", values);
		elements.confirmText.textContent = text("confirmText", values);
		setState("idle");
		showStatus(value ? "start" : "needDownload");
	}

	// ---- recognition worker

	function onWorkerMessage(event) {
		var data = event.data;
		switch (data.type) {
			case "reply": {
				var reply = replies[data.id];
				delete replies[data.id];
				if (data.error)
					reply.reject(Object.assign(new Error(data.error.message), { code: data.error.code }));
				else
					reply.resolve(data.result);
				break;
			}
			case "progress": {
				elements.progress.value = data.done / data.total;
				elements.downloadText.textContent = text("downloading", { done: Math.round(data.done / MB), size: Math.round(data.total / MB) });
				break;
			}
			case "checking": {
				elements.downloadText.textContent = text("checking");
				break;
			}
			case "level": {
				if ("listening" === state)
					elements.level.style.width = Math.min(100, Math.round(Math.sqrt(data.value) * 100)) + "%";
				break;
			}
			case "writing":
			case "listening": {
				if ("listening" === state)
					showStatus(data.type);
				break;
			}
			case "text": {
				insertText(data.text);
				elements.last.lang = data.language;
				elements.last.textContent = data.text;
				elements.lastBox.hidden = false;
				break;
			}
			case "stopped": {
				if (onStopped)
					onStopped();
				break;
			}
			case "error": {
				closeMicrophone();
				showError(data);
				resetWorker();
				setState("idle");
				showStatus("start");
				break;
			}
		}
	}

	function resetWorker() {
		if (worker)
			worker.terminate();
		worker = null;
		var waiting = replies;
		replies = {};
		for (var id in waiting)
			waiting[id].reject(Object.assign(new Error("worker stopped"), { code: "engine" }));
	}

	function ask(command, data, transfer) {
		if (!worker) {
			worker = new Worker("scripts/worker.js");
			worker.onmessage = onWorkerMessage;
			worker.onerror = function(event) {
				event.preventDefault();
				onWorkerMessage({ data: { type: "error", code: "engine", message: event.message || "worker" } });
			};
		}
		return new Promise(function(resolve, reject) {
			var id = ++lastId;
			replies[id] = { resolve: resolve, reject: reject };
			worker.postMessage(Object.assign({ command: command, id: id, language: language() }, data), transfer || []);
		});
	}

	// ---- editor

	function insertText(value) {
		// a cell is typed into: pasting would replace what was dictated before
		var method = "cell" === window.Asc.plugin.info.editorType ? "InputText" : "PasteText";
		window.Asc.plugin.executeMethod(method, [value + " "]);
	}

	// ---- microphone

	async function openMicrophone() {
		var stream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true } });
		} catch (error) {
			var codes = { NotAllowedError: "micBlocked", SecurityError: "micBlocked", NotFoundError: "micMissing" };
			throw Object.assign(new Error(error.name + ": " + error.message), { code: codes[error.name] || "micBusy" });
		}
		recording = { stream: stream };
		var context = recording.context = new AudioContext({ sampleRate: 16000 });
		await context.audioWorklet.addModule("scripts/recorder.js");
		var channel = new MessageChannel();
		await ask("listen", { input: channel.port2 }, [channel.port2]);
		var node = recording.node = new AudioWorkletNode(context, "speech-recorder", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
		node.port.postMessage({ output: channel.port1 }, [channel.port1]);
		context.createMediaStreamSource(stream).connect(node);
		await context.resume();
		// the microphone was unplugged
		stream.getAudioTracks()[0].onended = stop;
	}

	function closeMicrophone() {
		if (!recording)
			return;
		recording.stream.getTracks().forEach(function(track) { track.onended = null; track.stop(); });
		if (recording.context)
			recording.context.close();
		recording = null;
	}

	async function start() {
		showError(null);
		setState("busy");
		try {
			showStatus("loading");
			await ask("load");
			showStatus("starting");
			await openMicrophone();
			setState("listening");
			showStatus("listening");
		} catch (error) {
			closeMicrophone();
			showError(error);
			setState("idle");
			showStatus("start");
		}
	}

	async function stop() {
		if ("listening" !== state)
			return;
		setState("finishing");
		showStatus("finishing");
		await new Promise(function(resolve) {
			onStopped = resolve;
			recording.node.port.postMessage({ end: true });
		});
		onStopped = null;
		closeMicrophone();
		setState("idle");
		showStatus("start");
	}

	// ---- speech files

	async function install(command, data) {
		showError(null);
		setState("busy");
		elements.downloadStart.hidden = elements.fromFile.hidden = true;
		elements.progress.hidden = elements.cancel.hidden = "download" !== command;
		elements.progress.value = 0;
		try {
			setInstalled((await ask(command, data)).installed);
		} catch (error) {
			setInstalled(false);
			showError(error);
		}
	}

	// a deleted speech file must be downloaded again, so it is never deleted by one click
	function askToDelete(value) {
		elements.confirm.hidden = !value;
		elements.file.hidden = value;
		elements.mic.disabled = elements.language.disabled = value;
		(value ? elements.confirmNo : elements.remove).focus();
		if (value)
			elements.confirm.scrollIntoView({ block: "nearest" });
	}

	async function refresh() {
		showError(null);
		elements.lastBox.hidden = true;
		setState("busy");
		try {
			setInstalled((await ask("status")).installed);
		} catch (error) {
			setInstalled(false);
			showError(error);
		}
	}

	function initialize() {
		["language", "mic", "status", "download", "progress", "error", "last", "file", "confirm", "remove", "files"].forEach(function(id) { elements[id] = byId(id); });
		elements.level = byId("level-value");
		elements.downloadTitle = byId("download-title");
		elements.downloadText = byId("download-text");
		elements.fileText = byId("file-text");
		elements.confirmTitle = byId("confirm-title");
		elements.confirmText = byId("confirm-text");
		elements.confirmNo = byId("confirm-no");
		elements.lastBox = byId("last-box");
		elements.downloadStart = byId("download-start");
		elements.cancel = byId("download-cancel");
		elements.fromFile = byId("from-file");

		translate(new URLSearchParams(window.location.search).get("lang"));
		elements.language.value = localStorage.getItem(LANGUAGE_KEY) || "kn";
		if (!elements.language.value)
			elements.language.value = "kn";

		elements.language.onchange = function() {
			localStorage.setItem(LANGUAGE_KEY, language());
			refresh();
		};
		elements.mic.onclick = function() { "listening" === state ? stop() : start(); };
		elements.downloadStart.onclick = function() { install("download"); };
		elements.cancel.onclick = function() { worker.postMessage({ command: "cancel" }); };
		elements.fromFile.onclick = function() { elements.files.click(); };
		elements.files.onchange = function() {
			var files = Array.from(elements.files.files);
			elements.files.value = "";
			if (files.length)
				install("import", { files: files });
		};
		elements.remove.onclick = function() { askToDelete(true); };
		elements.confirmNo.onclick = function() { askToDelete(false); };
		byId("confirm-yes").onclick = function() { install("remove"); };
		elements.confirm.onkeydown = function(event) {
			if ("Escape" === event.key) {
				event.stopPropagation();
				askToDelete(false);
			}
		};
		window.addEventListener("pagehide", closeMicrophone);
		refresh();
	}

	var started = false;
	window.Asc.plugin.init = function() {
		if (!started) {
			started = true;
			initialize();
		}
	};
	window.Asc.plugin.button = function() { this.executeCommand("close", ""); };
	window.Asc.plugin.onThemeChanged = function(theme) { window.Asc.plugin.onThemeChangedBase(theme); };
	window.Asc.plugin.onTranslate = function() {};
})(window);
