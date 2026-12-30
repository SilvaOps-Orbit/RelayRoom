# Account service setup

Relay Room works locally without an account. Email/password, GitHub and Apple sign-in become available after connecting a Supabase project. No hosted project or provider credentials are included.

## Configure Supabase

1. Create a project at [Supabase](https://supabase.com/dashboard). In Authentication, enable the email provider. Choose whether to require email confirmation and configure your SMTP service for production.
2. In Authentication URL configuration, add the redirect URL pattern `http://127.0.0.1:32148/auth/callback**` to the allowed redirect URLs. The app appends a random nonce to the callback. Keep this entry limited to the loopback address and callback path.
3. Copy the project URL and its publishable key or legacy anon key from the project settings. In Relay Room, open **Account → Account service setup**, enter both, and save.
4. To enable the same service for a distributed build, edit `auth-config.json` before building. Include only the public project URL and publishable/anon key. Never commit a service-role key, secret key, OAuth client secret or Apple private key.

## GitHub

Create a GitHub OAuth App in GitHub developer settings. Set its authorization callback URL to `https://PROJECT_REF.supabase.co/auth/v1/callback`, replacing the project reference. Enable GitHub in Supabase Authentication providers and enter the OAuth client ID and secret there. Test **Continue with GitHub** in Relay Room.

## Apple

Configure Sign in with Apple in the Apple Developer portal using a Services ID and the Supabase callback URL above. Configure the associated identifiers, domains and return URL according to Apple's requirements. Enable Apple in Supabase and enter the Services ID and generated client secret. Apple credentials require maintenance and the developer account may require enrollment. Test **Continue with Apple** in Relay Room.

## Behavior and limitations

OAuth opens the system browser and returns to a temporary loopback listener on port 32148 using PKCE. Close other instances if the port is busy. Sessions are stored using Electron's operating-system secure storage. Email confirmation can require the user to return and sign in manually.

Account sign-in establishes identity only. Chats, project files and API keys remain on the device; cloud synchronization, hosted account administration and shared workspaces are not implemented. AI provider API keys are configured separately in Settings and may incur charges. Test all providers against your own Supabase project before distributing a build.
