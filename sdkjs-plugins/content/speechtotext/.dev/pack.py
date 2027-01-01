#!/usr/bin/env python3
"""Creates deploy/speechtotext.plugin, the file that users install."""

import os
import zipfile

PLUGIN_DIR = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
EXCLUDED = (".dev", "deploy")


def main():
  output = os.path.join(PLUGIN_DIR, "deploy", os.path.basename(PLUGIN_DIR) + ".plugin")
  os.makedirs(os.path.dirname(output), exist_ok=True)
  with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for folder, folders, files in os.walk(PLUGIN_DIR):
      if folder == PLUGIN_DIR:
        folders[:] = [name for name in folders if name not in EXCLUDED]
      folders.sort()
      for name in sorted(files):
        path = os.path.join(folder, name)
        archive.write(path, os.path.relpath(path, PLUGIN_DIR).replace(os.sep, "/"))
  print(output + ": " + str(round(os.path.getsize(output) / 1e6, 1)) + " MB")


if __name__ == "__main__":
  main()
