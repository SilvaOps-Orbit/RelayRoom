# Task queue and token settings

Open **Task queue** in the sidebar to configure scheduling. **One task at a time** runs one queued task across the workspace. **Multiple tasks at once** allows up to four concurrent tasks, with a separate limit per project. The limits apply to tasks. A task can make parallel provider calls during drafting or review.

## Add and manage work

- Send a chat message to queue it. Start a new conversation for another task.
- In **Project studio → Dashboard**, use **Queue task** on a task card. A configured assignee is used when available. Otherwise the connected providers are selected.
- Hold a project to stop its active tasks and keep its queued tasks from starting. Resume the project when ready. Completed provider stages are checkpointed for reuse after a pause or restart.
- Cancel a task in the queue to remove its pending work. A provider may still bill for a request already received.

## Token efficiency

**Economy** uses shorter output limits, fewer recent turns and smaller memory excerpts. It routes to fewer providers and skips planning and peer review. **Balanced** uses moderate context and output limits and at most one review round. **Thorough** allows larger context and up to the configured review rounds. Economy and Balanced reuse a single successful draft as the final answer when only one provider contributes. Memory excerpts are selected using words in the task when the full memory exceeds the profile limit. Attached files are sent as supplied.

Usage and budget estimates remain approximate. Provider token accounting and billing can differ. Running tasks share the project budget reservation ledger. Each provider handles one live request at a time to reduce rate-limit bursts.

## Provider limits

The default **Ask me** policy pauses a task when a provider reports exhausted quota or a rate limit. In the queue, choose **Use other providers** to retry with another connected provider, or hold the project. **Use other connected providers** reroutes automatically when possible. **Hold until available** waits for the affected provider.

Temporary rate limits can resume after the provider's retry time under Ask or automatic fallback. Hard quota exhaustion requires **Tokens refreshed** after you restore access. Under Hold until available, use **Tokens refreshed** to resume manually. If all providers are limited, the task waits. Provider APIs do not always expose remaining credits or reset times, so limit detection depends on their error responses.

Queued work and checkpoints are stored locally. Running tasks are requeued when the app restarts. A request interrupted during shutdown may need to be sent again. Review AI outputs and proposed changes before applying them.

## Start a prompt immediately

Send another prompt while a conversation is pending to create a separate queued conversation. In Task queue, select a provider and choose Start now to prioritize that prompt. This overrides serial and per-project scheduling up to four active tasks. Provider requests still respect quota and the one-request-per-provider limit.
