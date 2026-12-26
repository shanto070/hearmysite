# HearMySite

Hear your website the way a blind visitor does, fix what is broken, and hear it again.

Most accessibility checkers print a list of rule violations. HearMySite plays the page aloud, in the order a screen reader would announce it. "Button. Button. Image, no description." Each announcement is a stud on a strip modelled on tactile paving, and the empty ones stand out. Every common fault gets an editable fix. Switch to "With fixes" and the same page is changed, checked again and read again.

## Run it

Needs Node.js 20.12 or newer. There is nothing to install.

    node server.js

Open http://localhost:8080 and choose the sample clinic, enter an address, or paste HTML. On Windows, START.bat does both steps.

The two AI buttons need a Gemini key: copy `.env.example` to `.env` and put the key there. Everything else works without it.

To put it online, deploy the folder to Cloudflare Pages with `public` as the output directory. The `functions` folder is picked up automatically, and the key goes in as a secret named `GEMINI_API_KEY`.

## How it works

1. The server fetches the page. Private network addresses are refused, also after redirects.
2. The browser removes the page's scripts and opens the copy in a sandboxed frame with its own origin.
3. Inside the frame, [axe-core](https://github.com/dequelabs/axe-core) finds rule violations, and our code builds the list of announcements from each element's computed role and name.
4. Fixes are suggested from evidence on the page: a caption, a placeholder, an icon name, a file name, or the nearest text colour with enough contrast. The person confirms or rewrites them.
5. "With fixes" applies them to the copy, runs the checks again and shows how many problems are left.

AI does two jobs only: describing an image, and finding wording that exists but says nothing, such as "read more". A wording finding is shown only if it quotes the page exactly. Anything else is dropped (`keepProven` in `lib/ai.js`).

## Limits

- The spoken text is a simulation. Real screen readers differ from each other.
- Automatic checks find only part of the problems. Test with blind people too.
- The two AI buttons have been tested with stand-in answers only, not yet with a live key.
- The copy has no scripts, so content that loads later may be missing.

## Tests

    npm test

## Credits

axe-core by Deque Systems (MPL 2.0, in `public/vendor`). Typeface: Atkinson Hyperlegible Next by the Braille Institute. The sample clinic is invented. The code was written with the help of Claude, an AI assistant.
