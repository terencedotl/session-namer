# Session Namer

Names the current session after the first message and every three messages using the session's own agent and rename tool. Existing custom titles are protected.

Install the repository folder as a plugin in Pi Roam 1.10.0:

```sh
pi-roam --dir /path/to/test-pi plugin install .
```

Run the command from the repository root while the target Pi is running. Use the intended Pi's selector when enabling the plugin outside a test instance. The worker uses Pi Roam's existing Rename permission and never selects another workspace or conversation. The current model generates the title as part of its turn, with no separate model request. The standard Session Namer template and the first-and-every-third schedule apply independently of Pi CLI settings.

The first title is eligible when it matches Pi Roam's title derived from the first message. Subsequent updates require the last confirmed Session Namer title. The worker checks the title again before the native tool runs. A custom label identical to the title derived from the first message cannot be distinguished from the default before the first successful update. Restoring the last generated title makes later checkpoints eligible again.
