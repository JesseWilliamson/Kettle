# Learnbetter for iPhone and iPad

This is an unsigned iOS 17+ Capacitor preview. The React editor, local vault and graph are bundled inside the app. No Learnbetter server is needed to open your notes. A browser vault, a desktop vault and the iOS vault are separate. Test with copies and keep a backup outside the app. Deleting the app can delete its notes.

## Run in Xcode

1. On a Mac, run `npm ci --ignore-scripts` and `npm run ios:sync` from the repository root.
2. Open ios/App/App.xcodeproj in Xcode 26 or newer. Allow Swift Package Manager to resolve the dependencies online.
3. Choose the App scheme and an iPhone simulator. Press Run.
4. For a personal device, select the App target, Signing & Capabilities and your development team. Use a unique bundle identifier if required. Select your paired device and press Run.

To rebuild from source with Node 24, run `npm ci --ignore-scripts` and `npm run ios:sync` at the root. The optional GitHub Actions workflow builds for Simulator only when manually started from a repo with this workflow on its default branch. Check macOS runner pricing first.

## Device checks before using important notes

- Create a note, edit a task, rotate with the keyboard open, quit and reopen offline. Confirm the note persisted.
- Open Graph, zoom, drag, tap a node and return to the editor.
- Choose Export notes as ZIP and Save to Files. Check the ZIP on another device. Cancel a second export and verify the original vault is unchanged.
- Check tablet split view, light and dark appearance, and safe areas on a phone with a camera cutout.

The archive passed the TypeScript and web builds, Capacitor sync and Chromium touch emulation. Native compilation, signing and real-device behavior still require Apple tooling. Desktop ACP and desktop ChatGPT login are unavailable here. Recording depends on WebKit codec support. This build includes no automatic transfer from Safari.
