// Speech models. They are not part of the plugin: each one is downloaded once, on the first use of
// its language, and kept on the computer. A file is accepted only if its SHA-256 is the one given here,
// so a changed file in the bucket is refused until its size and SHA-256 are changed here too.
// The first address is the bucket of Nudi Kacheri, the second one the original project: it is used
// when the first does not answer.
var SPEECH_MODELS = {
	kn: {
		tokens: "engine/tokens-kn.txt",
		files: [{
			name: "model.int8.onnx",
			size: 197595728,
			sha256: "b226ce7e4ea35b0dd66991964bd00e011b6b14b0fcdf4f7d1cccd777781c94dc",
			urls: [
				"https://huggingface.co/buckets/kagapa/nudikacheri-speech-models/resolve/indicconformer-sherpa-onnx/kn/model.int8.onnx",
				"https://huggingface.co/parismitaglobalsolutions/indicconformer-sherpa-onnx/resolve/9721eb71eea141fae0982cfcdb9dd2e3d4953c4a/kn/model.int8.onnx"
			]
		}],
		config: function(paths) { return { nemoCtc: { model: paths[0] } }; }
	},
	en: {
		tokens: "engine/tokens-en.txt",
		files: [{
			name: "encoder_model.ort",
			size: 13281600,
			sha256: "94e90a4654fc45cdfedb77c4c08e1739f48862998e58fada384b25118134f221",
			urls: [
				"https://huggingface.co/buckets/kagapa/nudikacheri-speech-models/resolve/sherpa-onnx-moonshine-tiny-en/encoder_model.ort",
				"https://huggingface.co/csukuangfj2/sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27/resolve/d1e6c30921780b8508d04b492dfb3ce8a51605d4/encoder_model.ort"
			]
		}, {
			name: "decoder_model_merged.ort",
			size: 30412256,
			sha256: "cf524c4862d36e9e5ab032eddc73637efd822d70e868ac575cf1a46e1e4708a0",
			urls: [
				"https://huggingface.co/buckets/kagapa/nudikacheri-speech-models/resolve/sherpa-onnx-moonshine-tiny-en/decoder_model_merged.ort",
				"https://huggingface.co/csukuangfj2/sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27/resolve/d1e6c30921780b8508d04b492dfb3ce8a51605d4/decoder_model_merged.ort"
			]
		}],
		config: function(paths) { return { moonshine: { encoder: paths[0], mergedDecoder: paths[1] } }; }
	}
};
