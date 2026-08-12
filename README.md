# ADHD Command Center - Zentinel Odin

Mobile-first PWA ADHD focus app with local-first storage, update checking, and offline app shell caching.

## What is included

- Mission tasks with priority, estimates, scheduling, reminders, focus lock, completion flow
- Sprint timer with sprint/break phases and persisted state
- Brain dump capture and AI sort
- Win log and AI pattern check
- Stress reset breathing, fear check prompts, daily affirmation
- AI provider router: auto, local Ollama, cloud OpenAI-compatible endpoint
- Version check via public version.json
- Service worker offline cache and update banner flow

## No login requirement

Users do not need a GitHub login. The app and version metadata are static files served publicly by GitHub Pages.

## Local storage keys

- adhd_schema_version
- adhd_tasks
- adhd_focus_id
- adhd_wins
- adhd_brain_dumps
- adhd_reminders
- adhd_sprint_state
- adhd_ai_provider
- adhd_ai_config
- adhd_installed_version
- adhd_sprints_YYYY-MM-DD

## GitHub Pages setup

1. Create a dedicated GitHub repository named adhd-command-center-zentinel.
2. Push this folder contents to the repository root.
3. In GitHub: Settings -> Pages.
4. Set Source to Deploy from a branch.
5. Select branch main and folder / (root).
6. Save and wait for deploy.

Your app URL will be:

https://YOUR_USERNAME.github.io/adhd-command-center-zentinel/

## Version checking model

- App checks ./version.json at startup with cache bypass.
- If remote version is newer than local installed version, update banner appears.
- User taps Update and service worker activates waiting build.
- App reloads and stores installed version.

## Releasing an update

1. Edit files.
2. Bump version in version.json.
3. Commit and push.
4. Wait for Pages to redeploy.
5. Users get update prompt on next launch.

## Optional local Ollama setup

1. Install Ollama from ollama.com.
2. Run: ollama pull llama3.1:8b
3. Run: OLLAMA_ORIGINS=* ollama serve
4. In app Settings, choose Ollama mode and test connection.

## Privacy and safety notes

- All core app data remains in browser storage.
- Cloud API keys are stored locally in browser storage if entered.
- Use Export regularly for backup.
