# flybyflo/t3code

This is a fork of [pingdotgg/t3code](https://github.com/pingdotgg/t3code), maintained by agents. This file is their contract. Read it before changing anything, and keep it current in the same PR as the change.

## Remotes and GitHub

- `origin` is `flybyflo/t3code`. Push here.
- `upstream` is `pingdotgg/t3code`. Fetch only. Its push URL is disabled.
- `gh` defaults to the fork, but pass `--repo flybyflo/t3code` to every `gh pr` and `gh issue` command anyway. Never open PRs, issues, or comments on `pingdotgg/t3code` unless the developer asks for an upstream contribution.
- GitHub Actions are off on the fork, because the upstream release and deploy workflows would run here. Checks run locally.
- PRs merge with a merge commit. Squash and rebase merges are disabled on the repo, because squashing a sync PR drops upstream history and breaks the next sync.
- The `AGENTS.md` rule "never make a PR unless asked" holds, except that the scheduled upstream sync is asked to open its PR.

## Rules for customizations

1. Fork code lives in new files under a `fork/` folder in the package it belongs to, such as `apps/web/src/fork/`, `apps/server/src/fork/`, or `packages/contracts/src/fork/`. An upstream file gets only the smallest hook that calls into it, ideally one import and one call.
2. Prefer an existing extension point (settings, providers, MCP servers, themes, skills) over patching core code.
3. Never reformat, rename, or move upstream files. Never edit `.repos/` or upstream workflows. Each extra touched line is a future merge conflict.
4. Every customization gets an entry under Customizations, in the same PR.
5. Every customization gets a behavior test next to its code (`vp test run <file>`). Pure UI with no testable logic gets a written manual check in its entry instead.
6. Upstream's `AGENTS.md` rules still apply to fork code.
7. Something generic, such as a missing setting or hook, goes under Upstream candidates. Each one upstream accepts removes a patch.

## Customizations

None yet. Use this template:

```md
### <name>

- Why: <what the developer wanted and why upstream doesn't cover it>
- Code: `apps/web/src/fork/<name>/`
- Upstream touchpoints: `apps/web/src/<file>.tsx` (one-line hook in `<Component>`)
- Check: `vp test run apps/web/src/fork/<name>/<name>.test.ts`; manual: <steps>
- Drop when: <upstream change that makes this obsolete>
```

### iPad Pencil annotations

- Why: draw on a thread's localhost preview with the Apple Pencil and squeeze to send the annotated screenshots into that thread, with REF snips from other sites. Ports `pencil-devtools` into the app without its relay.
- Code:
  - Native (iOS only): `apps/mobile/modules/t3-preview-tunnel/ios/fork/`. `T3PencilController.swift` injects the overlay into the `pencil` content world, handles squeeze and double-tap, keeps the Pencil from scrolling, takes the screenshots, catches REF chip drops, and emits `onPencilNote`. It owns the notes: a process-lifetime store keyed by thread holds each note's geometry and state, with a global revision on every snapshot. It also owns each thread's dropped REF snips until they are sent, removed, or Pencil turns off. `T3PencilReferenceView.swift` is the REF pane with Pencil marquee snipping and draggable chips. `pencil-overlay.js` is the in-page overlay, a plain-JS port of `pencil-devtools/overlay/overlay.ts`, shipped as the `T3PencilOverlay` resource bundle. It keeps only the unsent draft and renders native's notes, matching notes to the preview's origin and path. It rehydrates on every `pageshow` so a page back from the back-forward cache repaints current notes, or unmounts if Pencil is off. `T3InspectorResizeView.swift` draws the inspector grip at the seam and tracks drags in the split view's coordinate space. Its touch target spans both columns at the grip.
  - JS: `apps/mobile/src/fork/pencil/`. `usePencilNotes.ts` turns on Pencil only on an iPad preview opened from a thread, queues each note into that thread through the thread outbox (`dispatchMode: "queue"`, `restoreToDraft: false`, so it waits behind a running turn and never touches the composer draft), and pushes job states with `setPencilJobs`. `pencilJobs.ts` derives each job's state from the run whose `userMessageId` is the note's message, or fails it when the outbox drops that message or it has been out of the outbox for 30 seconds without a run, and keeps a finished job's result after its run leaves the thread window. `pencilNote.ts` builds the message text, a port of `pencil-devtools/relay/prompt.ts` and the relay's closing paragraph. `PencilReferencePane.tsx` owns the REF pane, its browser-bar toggle, and the draggable split between the REF pane and the page. `DockedPreviewViewport.tsx` fits a 1920 × 1080 viewport inside that split, scaling the webview without changing its layout dimensions. `FullscreenPreviewControls.tsx` toggles the bottom browser overlay when the iPad preview is maximized and uses the system's Liquid Glass material for both the button and toolbar; `PencilReferenceView.tsx` wraps the native `T3PencilReferenceView`.
- Upstream touchpoints:
  - `apps/mobile/modules/t3-preview-tunnel/ios/T3TunnelWebView.swift`: the `onPencilNote` dispatcher and `pencil` controller properties, `pencil.attach(webView)` in `attachWebView()`, and `pencil.didCommit()` in `didCommit`, which ends a capture in flight and invalidates the old document.
  - `apps/mobile/modules/t3-preview-tunnel/ios/T3PreviewTunnelModule.swift`: `onPencilNote` in `Events`, the `pencilEnabled` and `pencilScope` props and `setPencilJobs(scope, jobs)` function on the tunnel view, and the `T3PencilReferenceView` and `T3InspectorResizeView` view definitions.
  - `apps/mobile/modules/t3-preview-tunnel/ios/T3PreviewTunnel.podspec`: `fork/*.swift` in `source_files` and the `T3PencilOverlay` resource bundle.
  - `apps/mobile/src/features/browser/TunnelWebView.tsx`: the `pencilEnabled`, `pencilScope` and `onPencilNote` props (iOS only, always passed there so turning Pencil off reaches the view) and `setPencilJobs` on `TunnelWebViewRef`.
  - `apps/mobile/src/features/browser/LocalPreviewRouteScreen.tsx`: the optional `threadId` route param and prop, the `usePencilNotes` call, its props on `TunnelWebView`, the REF toggle in the bar's `trailing`, and the `PencilPreviewSplit` around the page. The docked toolbar stays above the scroll area and offers the 16:9 viewport option. Its test mocks the two fork modules.
  - `apps/mobile/src/features/browser/BrowserBar.tsx`: `RoundButton` is exported for the REF toggle. The immersive option renders the existing controls in the fork's bottom overlay and hides the status bar.
  - `apps/mobile/src/features/layout/createWorkspaceStackNavigator.ios.tsx`: hosts the fork's native inspector grip in the active pane. The REF split reuses `workspace-pane-divider.tsx`.
  - `knip.jsonc`: an entry for `pencil-overlay.js`, which nothing imports.
  - `apps/mobile/src/features/browser/useOpenLocalPreview.ts` and `apps/mobile/src/features/threads/thread-inspector-preview.tsx`: pass the thread id to the preview. The inspector's `LocalPreviewScreen` key includes the thread id, so switching threads drops unsent ink.
- Check: `vp test run apps/mobile/src/fork/pencil/pencilJobs.test.ts apps/mobile/src/fork/pencil/pencilNote.test.ts`; manual on an iPad with a Pencil: open a thread's localhost preview. In the inspector, drag its left grip repeatedly, starting on either side of the seam. Try a short drag and a full-width drag. Scroll the docked page and check that its toolbar stays above the page at the same height. In Viewport, choose 16:9 and resize the inspector. A page that reports its viewport should still show 1920 × 1080. Choose Fit to screen to return to the pane's dimensions. Maximize the page and check that the controls are hidden. Use the bottom-right button to show and hide them. Open REF and drag the divider in the inspector and in full screen. Draw (a finger still scrolls), double-tap the Pencil to undo, squeeze to send. Snip a REF from the REF pane, drag it onto the page, draw an arrow from it to an element, squeeze. While the thread runs the note, its pill goes from waiting to working (the agent's latest sentence) to done (its summary). Visit the same path on another localhost port in the thread. Check that the note appears only on the original port.
- Drop when: upstream ships Pencil annotations in the mobile preview.

### Compact iPad thread sidebar

- Why: fit more threads in the iPad sidebar and show the same project and machine details as the desktop list.
- Code: `apps/mobile/src/fork/sidebar/`.
- Upstream touchpoints: the mobile home list and thread row renderer use the sidebar presentation. The thread row settings and list share the desktop default layout, `DEFAULT_STORED_SIDEBAR_ROW_LAYOUT` from `@t3tools/shared/sidebarRowLayout`, through `useThreadRowLayoutDefaults()`.
- Check: open the sidebar alongside a conversation on iPad. Check that the visible space around the selected row's content looks even. Check that project and time appear above an idle thread's title, with machine and provider below it. Select a thread, search, filter by project and environment, enter and cancel multi-select with the bar's Select button, create a thread, and switch tabs. In Settings, change the thread row layout and reset it. Check the list again in a narrow window.
- Drop when: upstream offers a desktop-density thread sidebar for iPad.

### iPad thread details panel

- Why: make the iPad thread screen read like desktop. A details card sits beside the conversation, like desktop's right card, and the chat text is two points smaller, near desktop's 14px.
- Code: `apps/mobile/src/fork/thread-panel/`. `ThreadPanelScope.tsx` decides where the panel goes, holds the hide/show choice for the app session, adds the header toggle, and lowers the base font size for the thread screen on a regular-width iPad, and one step further inside the 260-point panel. `ThreadDetailsPanel.tsx` shows these rows: the machine, the branch (opens the Git sheet with push, commit, and PR actions), changes vs the base branch (opens the review), linked PRs with their check status, the thread's automations with on/off switches, and usage limits. `threadPanelModel.ts` decides when the panel fits and works out the font size and the change counts. The panel shows only on a regular-width iPad when the thread column is at least 780 points wide. It hides while the native inspector is open, and on drafts and threads shown in the inspector. The Git rows read the same status query as the thread header. The automations row opens the environment's live scheduled task subscription, which the thread otherwise opens only for automation messages. The branch row opens the Git sheet, not the inspector column, so the panel stays visible.
- Upstream touchpoints:
  - `apps/mobile/src/features/threads/ThreadScreenHost.tsx`: `ThreadScreenOutlet` wraps the header and body in `ThreadPanelScope` and the screen in `ThreadPanelLayout`. Its test mocks the fork module.
  - `apps/mobile/src/features/threads/ThreadHeader.tsx`: appends `useThreadPanelToggleAction()` to the bar's actions.
  - `apps/mobile/src/features/settings/appearance/AppearancePreferencesProvider.tsx`: exports `AppearancePreferencesOverride`, which provides a changed appearance to a subtree.
- Check: `vp test run apps/mobile/src/fork/thread-panel/threadPanelModel.test.ts`; manual on an 11" iPad in landscape with the sidebar open: open a thread in a git worktree that has a linked PR and an automation. The panel appears at the top right with the machine, branch, changes, PR, automation, and usage rows. Chat body, headings, and composer text are visibly smaller than on a phone, and the sidebar is unchanged. Tap the header's sidebar button to hide the panel, open another thread (it stays hidden), and tap again to show it. Open the localhost preview or the files inspector: the panel and its button go away and come back when the inspector closes. Toggle an automation and check Settings > Scheduled tasks agrees. Tap the branch, changes, and PR rows. Put the app in a narrow Split View or Slide Over: there is no panel, no button, and phone-size text. On an iPhone nothing changes.
- Drop when: upstream ships a thread details panel and desktop-density text on iPad.

## Upstream candidates

- Handle iOS inspector resizing at the split-view seam and let the column expand to the available width after reserving 320 points for the main pane.

## Syncing upstream

The scheduled T3 Code task "Sync T3 Code fork" runs this daily. It also works by hand.

1. Run `fork/sync-upstream.sh` from the main checkout. It merges `upstream/main` into a fresh `fork/sync-upstream` branch in the sibling worktree `../t3code-sync`.
   - "up to date": stop.
   - "merged cleanly": go to step 3.
   - "conflicts" or "merge in progress": go to step 2.
2. Resolve each conflicted file in `../t3code-sync`. Keep upstream's version of their code and re-apply our touchpoint on top, using the customization's entry. If upstream rewrote the area, move the hook to the new equivalent spot and update the entry. If upstream now ships the feature, delete our version and its entry. Then `git commit --no-edit`. `rerere` is on, so a resolution recorded once replays in later syncs.
3. In `../t3code-sync`, run `vp i`, `vp run check` (type check, lint, and format), and every Check under Customizations. Fix breakage in fork code, not in upstream code.
4. Push with `git push --force-with-lease origin fork/sync-upstream`. Open the PR with `gh pr create --repo flybyflo/t3code --base main --head fork/sync-upstream --title "chore(fork): sync upstream"`, or edit the open one. The body lists the upstream range, each conflict and how it was resolved, the check results, and any customization that changed or was dropped.
5. Always merge the PR with `gh pr merge --repo flybyflo/t3code --merge fork/sync-upstream`, even if a check failed. The next run's script removes the old worktree.

If a check fails and the fix isn't clear, put the failure at the top of the PR body and merge anyway.
