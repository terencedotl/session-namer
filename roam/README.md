# Session Namer

Names the current session after the first message and every three messages using the session's own agent and rename tool. Existing custom titles are protected.

Install the npm package in a running Pi Roam 1.10.0 instance:

```sh
pi-roam --pi default plugin install npm:@terencel/session-namer
```

If the macOS app is installed in `/Applications` and `pi-roam` is outside your PATH, use its bundled CLI:

```sh
roam_runtime='/Applications/Pi Roam.app/Contents/Resources/runtime'
"$roam_runtime/node/bin/node" \
  "$roam_runtime/pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js" \
  --pi default plugin install npm:@terencel/session-namer
```

Use `--pi` or `--dir` to select the target Pi. The plugin ID is `terencel.session-namer`. It is enabled by default in the selected Pi. The worker uses Pi Roam's existing Rename permission and targets the current main conversation's workspace. The current model generates the title as part of its turn, with no separate model request. The standard Session Namer template and the first-and-every-third schedule apply independently of Pi CLI settings.

The first title is eligible when it matches Pi Roam's title derived from the first message. Subsequent updates require the last confirmed Session Namer title. The worker checks the title again before the native tool runs. A custom label identical to the title derived from the first message cannot be distinguished from the default before the first successful update. Restoring the last generated title makes later checkpoints eligible again.
