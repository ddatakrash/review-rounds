# Review Rounds

A Figma plugin that turns the comments of a reviewed page into the next version of it, with a checklist beside each piece.

![Review Rounds before and after opening a round](media/review-rounds.png)

When a client reviews ten pieces in Figma, the feedback ends up as forty comment bubbles on a page that has to stay as it was approved. So someone duplicates the page, renames it, goes through the bubbles one by one and keeps a list somewhere else. Review Rounds does that part.

Run it on `Launch v1` and it will:

1. Create `Launch v2` with a copy of every piece. The first page is not touched.
2. Read the open comments and find the piece and the layer each one points to.
3. Place a numbered pin where each comment was and a checklist next to the piece.

Tick a request in the plugin window and the checklist on the canvas follows. **Get new comments** adds what arrived later without disturbing what is already ticked. Comments that don't belong to any piece go under "General requests", and replies stay with the request they answer.

## Use

1. Download this repository.
2. In the Figma desktop app, open **Plugins > Development > Import plugin from manifest** and choose `manifest.json`.
3. Open the page that was reviewed and run the plugin.

Plugins can't read comments, so this one uses the Figma REST API and asks for a [personal access token](https://help.figma.com/hc/en-us/articles/8085703771159-Manage-personal-access-tokens) the first time. Give it only the `file_comments:read` scope. The token is kept in the local storage Figma gives to each plugin and is sent only to `api.figma.com`. **Remove token** deletes it.

## Limits

- The plugin reads comments and never writes them, so ticking a request does not resolve the comment in Figma.
- The number at the end of the page name is what defines the version. `Launch` becomes `Launch v2`.

## Development

Plain JavaScript, no build step. `npm test` covers the version names, how comments are grouped into requests, and how a comment is matched to a layer.

## License

[MIT](LICENSE)
