// Model files in IndexedDB, in pieces, so that an interrupted download continues where it stopped.
var ModelStorage = (function() {
	var PIECE = 8 * 1024 * 1024;
	var database = null;

	function request(req) {
		return new Promise(function(resolve, reject) {
			req.onsuccess = function() { resolve(req.result); };
			req.onerror = function() { reject(req.error); };
		});
	}
	async function store(mode) {
		if (!database) {
			var open = indexedDB.open("nudi-speech-to-text", 1);
			open.onupgradeneeded = function() { open.result.createObjectStore("pieces"); };
			database = await request(open);
		}
		return database.transaction("pieces", mode).objectStore("pieces");
	}
	function key(file, name) { return file.sha256 + "/" + name; }
	function range(file) { return IDBKeyRange.bound(file.sha256 + "/", file.sha256 + "/\uffff"); }
	function count(file) { return Math.ceil(file.size / PIECE); }

	return {
		PIECE: PIECE,
		// number of pieces stored without a gap from the beginning
		async pieces(file) {
			var keys = new Set(await request((await store("readonly")).getAllKeys(range(file))));
			var n = 0;
			while (n < count(file) && keys.has(key(file, n)))
				n++;
			return n;
		},
		async put(file, index, data) {
			var objects = await store("readwrite");
			await new Promise(function(resolve, reject) {
				objects.put(data, key(file, index));
				objects.transaction.oncomplete = resolve;
				objects.transaction.onabort = objects.transaction.onerror = function() { reject(objects.transaction.error); };
			});
		},
		async isReady(file) { return undefined !== await request((await store("readonly")).get(key(file, "ready"))); },
		async setReady(file) { await this.put(file, "ready", true); },
		async read(file) {
			var data = new Uint8Array(file.size);
			for (var i = 0; i < count(file); i++) {
				var piece = await request((await store("readonly")).get(key(file, i)));
				if (!piece)
					throw new Error("missing piece " + i + " of " + file.name);
				data.set(new Uint8Array(piece), i * PIECE);
			}
			return data;
		},
		async remove(file) { await request((await store("readwrite")).delete(range(file))); },
		// files of older plugin versions
		async removeOthers(files) {
			var known = new Set(files.map(function(file) { return file.sha256; }));
			var keys = await request((await store("readonly")).getAllKeys());
			for (var i = 0; i < keys.length; i++)
				if (!known.has(keys[i].split("/")[0]))
					await request((await store("readwrite")).delete(keys[i]));
		}
	};
})();
