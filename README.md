**English** | [日本語](README.ja.md)

# Prime Video Adapter

Recognizes Prime Video links you register as web bookmarks and reads the title information from the page. It works with the core "Web ブックマーク登録" (Web bookmark) extension, which fetches the page title and thumbnail.

## What it does

- Shows the Prime Video icon on bookmarks from `primevideo.com/…/detail/<ID>` and `amazon.co.jp/gp/video/detail/<ASIN>` (also `amazon.com`)
- Reads the title, year, rating, genre, number of seasons, cast, director, creator, and synopsis from the title page and shows them in the right panel. Items the page does not have are left out
- The "Title" item in the right panel shows only the title (without "Watch … | Prime Video")
- Records the site name, so `site:Prime Video` finds these bookmarks. In the search suggestions, `site:` is under `ext:`
- Makes the title, cast, and synopsis searchable
- Adds a "Refresh info" button to its section of the right panel. It fetches the details, the title, and the thumbnail again. "Refresh Metadata" in the right-click menu does the same

## How to use

Register a Prime Video title page URL with the Web bookmark button in the icon panel. Nothing else is needed.

## Good to know

- Whichever site the URL is from, the URL you entered is what gets registered. The title information is read from the primevideo.com page with the same title ID (the amazon.co.jp page has no thumbnail information that the Web bookmark dialog can use).
- The name in the list is the page title as the "Web ブックマーク登録" extension fetched it, so it can still include "Watch … | Prime Video". Rename it if you like.
- Amazon sometimes refuses requests from apps. Then the details are not fetched, and the right panel shows why and when to try again (the site name and the button are still added).
- For 15 minutes after a refusal, registering and "Refetch metadata" from the right-click menu do not read the page. Registering and the right-click menu read at most 10 pages per 5 minutes. "Refresh info" in the right panel always reads the page.
- Links like `amazon.co.jp/dp/<ASIN>` are not read, because they cannot be told apart from other products.
- It needs the "Web ブックマーク登録" extension. In the Extension panel, it is listed under that extension.
- This extension is not bundled with WhiteCanvas.

## Source

Start with `manifest.json` and `plugins/main.js`.
