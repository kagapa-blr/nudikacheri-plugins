# Speech to text

Type by speaking Kannada or English in Nudi Kacheri Suite: documents, spreadsheets and presentations.

* Free, without an account or a limit on use.
* Works without internet after the first download. The voice never leaves the computer.
* The plugin is small. The AI model of a language is downloaded once, on its first use: Kannada 198 MB, English 44 MB.

## Requirements

Nudi Kacheri Suite with microphone access for this plugin (`OnRequestMediaAccessPermission` in desktop-sdk `cefview.cpp`). Older versions show "The microphone is blocked".

## Install

Open a document, then **Plugins** > **Plugin Manager** > **NUDIKACHERI PLUGINS** > **Speech to text** > **Install**.

To install the plugin from a file: copy `deploy/speechtotext.plugin` to the computer, click **Install plugin manually** in the Plugin Manager and choose the file.

## Use

1. **Plugins** > **Speech to text**. The panel opens on the left.
2. Choose the language. The first time, click **Download** to get its AI model. This needs internet. Work in the document can continue, but keep the panel open. An interrupted download continues from where it stopped.
3. Put the cursor where the text should go, click the microphone and speak. The text appears after each short pause.
4. Click the microphone again to stop.

**Delete** removes the AI model of the chosen language to free disk space. The panel asks first, because the model must be downloaded again.

In a spreadsheet the text is typed into the selected cell.

## Known limits

* Kannada text has no punctuation, and numbers are written as words (`ಏಳು`, not `7`).
* Names, dialects and noisy rooms cause more mistakes. Check the text after dictation.

## Development

* `scripts/code.js` panel, `scripts/worker.js` recognition, `scripts/recorder.js` microphone, `scripts/level.js` loudness, `scripts/storage.js` stored models, `scripts/models.js` addresses and checksums of the models.
* The GUID in `config.json` is also in desktop-sdk `plugin_permissions.h`: only this plugin gets the microphone.
* `python .dev/update_engine.py` creates `engine/` from the official sherpa-onnx release.
* `scripts/translations.js` all texts. `translations/` only tells the Plugin Manager which languages the plugin has.
* `python .dev/pack.py` creates `deploy/speechtotext.plugin`. The Plugin Manager installs this file from the repository, so run it after every change, raise `version` in `config.json` and commit the file.
