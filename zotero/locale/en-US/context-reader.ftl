context-reader-name = Context Reader
context-reader-menu-root =
    .label = { context-reader-name }
context-reader-menu-library =
    .label = Open Context Reader Library
context-reader-menu-settings =
    .label = Model & Sync Settings…
context-reader-menu-toggle =
    .label = Toggle Contextual Highlights

context-reader-prefs-loading = Checking local sync…
context-reader-prefs-unavailable = Context Reader is still starting up.
context-reader-prefs-ready = Local sync is ready at { $endpoint }
context-reader-prefs-offline = Local sync is unavailable. Check whether another app is using the port.
context-reader-prefs-settings =
    .label = Open Model & Sync Settings
context-reader-prefs-highlights = Reading highlights
context-reader-prefs-marks =
    .label = Highlight saved expressions in PDFs, reading mode, EPUBs, and web snapshots
context-reader-prefs-skip-refs =
    .label = Skip references in research papers
context-reader-prefs-rescan =
    .label = Refresh highlights
context-reader-prefs-readers =
    { $count ->
        [one] { $count } reader view open
       *[other] { $count } reader views open
    }
context-reader-prefs-summary =
    { $count ->
        [one] { $count } expression indexed
       *[other] { $count } expressions indexed
    }  |  Google Drive: { $status ->
        [disconnected] Not connected
        [synced] Synced
       *[pending] Sync pending
    }
context-reader-prefs-failed = Couldn’t update the status. Try again.
