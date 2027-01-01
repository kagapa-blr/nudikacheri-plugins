#!/usr/bin/env python3
"""
Creates the files of engine/ from the official sherpa-onnx browser build.

  python .dev/update_engine.py [folder with files that are already downloaded]

To move to a new sherpa-onnx version change VERSION and the checksums (GitHub shows them on the release page).
"""

import hashlib
import os
import re
import sys
import tarfile
import tempfile
import urllib.request

VERSION = "2.0.4"
NAME = "sherpa-onnx-wasm-" + VERSION + "-vad-asr-whisper-tiny-en-silero-vad"
KANNADA = "https://huggingface.co/parismitaglobalsolutions/indicconformer-sherpa-onnx/resolve/9721eb71eea141fae0982cfcdb9dd2e3d4953c4a/"
ENGLISH = "https://huggingface.co/csukuangfj2/sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27/resolve/d1e6c30921780b8508d04b492dfb3ce8a51605d4/"
RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"

FILES = {
  NAME + ".tar.bz2": (RELEASES + "v" + VERSION + "/" + NAME + ".tar.bz2", "5f47e0259837a031dbd19d4b6e160f11f0df3dd485b635975795fc1ef295ec94"),
  "silero_vad.onnx": (RELEASES + "asr-models/silero_vad.onnx", "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6"),
  "tokens-kn.txt": (KANNADA + "tokens.txt", "ee60967630213f31951817ac8b402b92ec18cce80718a24a49b388e56672dfb2"),
  "tokens-en.txt": (ENGLISH + "tokens.txt", "2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049"),
}

ENGINE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine")


def get_file(name, folder):
  url, sha256 = FILES[name]
  path = os.path.join(folder, name)
  if not os.path.isfile(path):
    print("download " + url)
    urllib.request.urlretrieve(url, path)
  with open(path, "rb") as file:
    data = file.read()
  if hashlib.sha256(data).hexdigest() != sha256:
    raise RuntimeError("wrong checksum: " + path)
  return path, data


def write(name, data):
  with open(os.path.join(ENGINE_DIR, name), "wb") as file:
    file.write(data)
  print("engine/" + name + ": " + str(len(data)) + " bytes")


def create_script(read):
  loader = read("sherpa-onnx-wasm-main-vad-asr.js").decode("utf-8")
  # the demo downloads its own model package at the start, the plugin gives the models itself
  loader, count = re.subn(r'if\(!Module\["expectedDataFileDownloads"\]\).*?(?=var arguments_=\[\])', "", loader, count=1, flags=re.S)
  if count != 1 or ".data" in loader[:5000]:
    raise RuntimeError("the model package loader was not found, check the new sherpa-onnx build")
  asr = read("sherpa-onnx-asr.js").decode("utf-8")
  vad = read("sherpa-onnx-vad.js").decode("utf-8")
  # both files have functions with the same names
  return ("// sherpa-onnx " + VERSION + ", Apache License 2.0, https://github.com/k2-fsa/sherpa-onnx\n"
          "// Changed for this plugin by .dev/update_engine.py: one file, without the model package of the demo.\n"
          + loader +
          "\nvar SpeechEngine={};\n(function(){\n" + asr + "\nSpeechEngine.OfflineRecognizer=OfflineRecognizer;\n})();\n"
          "(function(){\n" + vad + "\nSpeechEngine.createVad=createVad;\n})();\n").encode("utf-8")


def main():
  os.makedirs(ENGINE_DIR, exist_ok=True)
  with tempfile.TemporaryDirectory() as temp_dir:
    folder = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else temp_dir
    archive, _ = get_file(NAME + ".tar.bz2", folder)
    with tarfile.open(archive, "r:bz2") as tar:
      members = {os.path.basename(member.name): member for member in tar.getmembers() if member.isfile()}
      read = lambda name: tar.extractfile(members[name]).read()
      write("sherpa-onnx.js", create_script(read))
      write("sherpa-onnx.wasm", read("sherpa-onnx-wasm-main-vad-asr.wasm"))
    for name in ("silero_vad.onnx", "tokens-kn.txt", "tokens-en.txt"):
      write(name, get_file(name, folder)[1])


if __name__ == "__main__":
  main()
