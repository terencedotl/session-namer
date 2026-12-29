# Session Namer

Names the current session after the first message and every three messages using the session's own agent and rename tool. Existing custom titles are protected.

Use a running Pi Roam 1.x instance from 1.10.0 onward. Its Node distribution needs npm for this installation method.

```sh
pi-roam --pi default plugin install npm:@terencel/session-namer
```

Use `--pi` or `--dir` to select the target Pi. The plugin ID is `terencel.session-namer`. It is enabled by default in the selected Pi.

### macOS app

If the running Pi reports that npm is unavailable, download the public npm package with your shell's npm. Install the extracted package as a folder source in the running Pi. Keep the folder while the plugin is installed. The command below uses the CLI bundled with the app in `/Applications`.

```sh
roam_runtime='/Applications/Pi Roam.app/Contents/Resources/runtime'
plugin_dir="$HOME/.local/share/session-namer/0.10.1"
mkdir -p "$plugin_dir"
archive=$(npm pack --silent --pack-destination "$plugin_dir" @terencel/session-namer@0.10.1)
tar -xzf "$plugin_dir/$archive" -C "$plugin_dir"
"$roam_runtime/node/bin/node" \
  "$roam_runtime/pi-roam/node_modules/@earendil-works/pi-roam/dist/pi-roam.js" \
  --pi default plugin install "$plugin_dir/package"
```

### Naming and title protection

The worker uses Pi Roam's existing Rename permission and targets the current main conversation's workspace. The current model generates the title as part of its turn, with no separate model request. The standard Session Namer template and the first-and-every-third schedule apply independently of Pi CLI settings.

The first title is eligible when it matches Pi Roam's title derived from the first message. Subsequent updates require the last confirmed Session Namer title. The worker checks the title again before the native tool runs. A custom label identical to the title derived from the first message cannot be distinguished from the default before the first successful update. Restoring the last generated title makes later checkpoints eligible again.
