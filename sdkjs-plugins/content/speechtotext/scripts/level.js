// Raises the sound of a quiet microphone: voice detection misses speech that is too soft.
class LevelControl {
	constructor() {
		this.peak = 0;
	}
	// changes the samples (0.1 s) in place, returns the loudness before the change
	apply(samples) {
		let loudest = 0;
		for (let i = 0; i < samples.length; i++)
			loudest = Math.max(loudest, Math.abs(samples[i]));
		// follows a louder voice at once and a quieter one within about two seconds
		this.peak = Math.max(loudest, this.peak * 0.9, LevelControl.QUIETEST);
		const gain = LevelControl.TARGET / this.peak;
		if (gain > 1)
			for (let i = 0; i < samples.length; i++)
				samples[i] *= gain;
		return loudest;
	}
}
LevelControl.TARGET = 0.5;
LevelControl.QUIETEST = 0.01; // the sound is raised 50 times at most
