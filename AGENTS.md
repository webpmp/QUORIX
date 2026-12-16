## Development Server Management

The goal is to avoid unnecessary development server instances while ensuring the AI coder always works against the correct project and checkout.

- Before starting a development server, check whether a healthy development server for the current project is already running.
- Identify the current project's root directory and verify that an existing server belongs to that project. Do not rely solely on a port number or process name.
- If a healthy server for the current project is already running, reuse it. Do not start another instance.
- If no healthy server for the current project exists, start it using the project's existing development command and configured port.
- Do not assume that a server from a previous session is still running or belongs to the current project.
- Do not hardcode a development port, project directory, process ID, or server instance into this instruction. Read the current project's configuration and runtime state.
- If the expected port is occupied by another project, identify the process and its working directory before taking action.
- Never kill unrelated processes or another project's healthy development server.
- Do not change project ports simply to work around an existing process.
- Avoid launching duplicate watchers, development servers, or backend processes.
- If multiple instances of the current project's server are running, identify which one is healthy and which ones are stale or redundant before taking action.
- Stop only confirmed stale or redundant processes belonging to the current project, and only when necessary.
- When browser verification is needed, connect to the existing project server whenever possible.
- Only restart a server when necessary, such as when it is unresponsive or a change genuinely requires a restart.
- Before restarting, explain why the restart is necessary.
- Do not repeatedly stop and restart the development server during routine coding, testing, or browser verification.
- After starting or restarting a server, verify that it is healthy and responding before proceeding.
- In the final report, state whether the existing server was reused, a new server was started, or a restart was required.
- Before launching any development command, check whether its associated frontend, backend, watcher, or child processes are already running for this project. Reuse the existing process tree rather than launching duplicate processes.