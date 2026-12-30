# Workspace storage

Relay Room stores workspace data in `workspace.sqlite` under Electron's user-data directory. SQLite uses a write-ahead log and transactions. Conversation headers and individual turns are stored separately, so saving a new response updates that conversation's latest turn. Project memory is stored in its own table. Unchanged records are left untouched.

The app still loads conversations into memory on startup and sends them to the desktop interface. Very large histories can therefore increase startup time and memory use. Chat text and project memory are stored as plain text in the database. Provider credentials remain protected with operating-system secure storage.

## Migration and backups

On first launch after upgrading, the app imports the existing `workspace.json` in a transaction. The original JSON and existing backups remain in place. If migration fails, the app reports the error and leaves the original file available for recovery.

The first save each day creates a consistent SQLite snapshot in the `backups` folder. Daily snapshots contain local workspace data and encrypted credentials. They are retained until you remove them. Keep backups private.

Use **Project studio → Tools → Export backup** to create a portable JSON project backup. The import option adds projects to the current workspace. Exported project backups omit provider credentials.

Close Relay Room before copying its user-data directory for a full backup. Include the database and any `workspace.sqlite-wal` and `workspace.sqlite-shm` files if present. Older app versions cannot read the SQLite database and may show the original, pre-migration JSON data.

## API keys and updates

Provider keys are encrypted using Electron safeStorage and stored in the user-data database. The updater replaces the application folder only, leaving user data in place. Keys remain available on the same OS account when secure storage is accessible. Keep a private workspace backup before major upgrades. Encrypted credentials may not be portable to another device or OS account.
