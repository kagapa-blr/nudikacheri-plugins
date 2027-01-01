// Audio thread: sends the microphone sound straight to the recognition worker, so a busy editor does not lose words.
class SpeechRecorder extends AudioWorkletProcessor {
	constructor() {
		super();
		this.buffer = new Float32Array(1600); // 0.1 s at 16 kHz
		this.length = 0;
		this.output = null;
		this.ended = false;
		this.port.onmessage = (event) => {
			if (event.data.output)
				this.output = event.data.output;
			else if (event.data.end) {
				this.send();
				this.output.postMessage({ end: true });
				this.ended = true;
			}
		};
	}
	send() {
		if (this.length && this.output) {
			const samples = this.buffer.slice(0, this.length);
			this.output.postMessage({ samples: samples }, [samples.buffer]);
		}
		this.length = 0;
	}
	process(inputs) {
		if (this.ended)
			return false;
		const channel = inputs[0] && inputs[0][0];
		if (channel) {
			for (let i = 0; i < channel.length; i++) {
				this.buffer[this.length++] = channel[i];
				if (this.length === this.buffer.length)
					this.send();
			}
		}
		return true;
	}
}
registerProcessor("speech-recorder", SpeechRecorder);
