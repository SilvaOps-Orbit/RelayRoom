# GitHub releases and automatic updates

The repository's Windows release workflow runs on pushes to `main` and can also be started manually from **Actions**. It tests the source, builds a Windows x64 portable app and an Inno Setup installer, signs a manifest and publishes the installer, ZIP and `latest.json` to GitHub Releases. A push alone does not install source files on a user's computer. The release must finish successfully first.

## One-time publisher setup

1. Generate an Ed25519 key pair outside the repository with `node tools/release.cjs keys C:\secure\relay-signing`. Keep a secure offline backup of the private key.
2. Add the private PEM contents as the repository Actions secret `RELAY_SIGNING_PRIVATE_KEY` under **Settings → Secrets and variables → Actions**. Never commit it.
3. Run `node tools/release.cjs channel https://github.com/OWNER/REPO/releases/latest/download/latest.json C:\secure\relay-signing.public.pem`. Commit the resulting `update-channel.json` with the public key and correct repository URL.
4. Ensure GitHub Actions can write repository contents. Push to `main` or run the workflow manually. Inspect the Actions run and published release.
5. Download and run the Windows setup executable from the release, or extract the portable ZIP and run `RelayRoom.exe`. Subsequent releases are checked at startup and every six hours. Verified updates download automatically and install on exit by default.

The initial project includes a configured public key and repository feed. The publisher must retain the corresponding private key and configure the Actions secret. Changing the key requires distributing a build that trusts the new key. Builds configured for a different repository need their own channel settings.

## Versioning and recovery

The workflow takes the major and minor numbers from `package.json` and uses the GitHub Actions run number as the patch number. Each successful run publishes a new version. Increase the major or minor number for a planned milestone. Avoid reusing release tags.

Updates verify the Ed25519 signature, platform, architecture, size and SHA-256. The app keeps the previous folder for recovery. Use **Updates** to check status or install a verified update manually. The portable installation's parent directory must be writable.
