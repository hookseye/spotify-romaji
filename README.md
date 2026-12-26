# romaji for spotify

a browser extension. it makes japanese song titles and artist names on open.spotify.com show up in romaji.

that is all it does, unless you turn on play counts. then it does two things.

| before | after |
|---|---|
| `夜に駆ける · YOASOBI` | `Yoru ni Kakeru · YOASOBI` |
| `残酷な天使のテーゼ · 高橋洋子` | `Zankoku na Tenshi no Teze · Takahashi Yoko` |
| `春が灯り - When Spring Glows · 米津玄師` | `Haru ga Akari - When Spring Glows · Yonezu Kenshi` |

lyrics are not touched. descriptions are not touched. the rest of spotify is not touched. you asked for names. you got names.

## install

it is not on the chrome web store. you install it the long way.

1. go to `chrome://extensions` (or `edge://extensions`). turn on developer mode.
2. click "load unpacked". pick this folder.
3. open or refresh open.spotify.com.

the first japanese name takes a second or two because a dictionary has to load. after that it is instant. names it has already seen are remembered between visits. this is called a cache. it is not exciting.

## settings

click the icon. there are five things.

- **show:** romaji only, or both. both looks like `夜に駆ける (Yoru ni Kakeru)`.
- **long vowels:** `Tokyo`, `Tōkyō` or `Toukyou`. people have opinions about this. pick one.
- **capitalize words:** `Kimi no Na wa` or `kimi no na wa`. this readme has already made its choice.
- **play counts:** a plays column in playlists, and sorting. off until you turn it on. see below.
- **your fixes:** a list of names you corrected. see below.

there is also a switch at the top. it turns everything off and puts the japanese back.

## when it gets a name wrong

it will get names wrong. kanji in names can be read several ways and the dictionary picks the common one. left alone, it reads 米津玄師 as "yonetsu genshi". he is not called that.

there is a built-in list of about 50 well-known artists and songs that it already knows the right reading for. for everything else:

right-click the name on spotify → "fix romaji for this name…" → type the correct romaji.

it is fixed everywhere, including inside longer titles that contain the name. leave the box empty to undo it. you can also add and remove fixes in the popup. this is the whole feature.

## play counts

turn on "plays column and sorting" in the popup. playlists get a **plays** column with how many times you have played each song. you, not everyone.

spotify does not tell extensions this number. it comes from two places:

- **your spotify history.** ask spotify for your "extended streaming history" on its [privacy page](https://www.spotify.com/account/privacy/), wait for the email, then popup → "import your full history" → choose the .zip. this is every play since you made the account. spotify takes its time with it. days, sometimes weeks.
- **counting from now on.** while spotify is open in this browser, songs you play for 30 seconds are added.

plays on your phone, while no spotify tab is open here, are only counted the next time you import. until you import something, songs with no known plays show `–`, because "0" would be a lie.

## sorting

with the same setting on, click a column name in a playlist: title, album, date added, plays or duration. click again to reverse it. once more puts the playlist back. title goes title → artist, like the spotify app. clicking `#` also puts it back.

- japanese titles are sorted by their romaji.
- only what you see is sorted. the playlist itself is not changed, and other people do not see it. dragging songs around is blocked while sorted, because that would change it.
- clicking a song plays that song. what plays after it is up to spotify, and spotify follows the playlist's own order.
- playlists only. not liked songs, not albums.

## how it works

- `content.js` looks at spotify's page for links to tracks, albums, artists and playlists, plus page headings and the tab title. it replaces the japanese text in those with romaji.
- the converting happens in a hidden extension page (`offscreen.html`) inside a web worker (`worker.js`), not in spotify's page. spotify does not notice.
- [kuromoji.js](https://github.com/takuyaa/kuromoji.js) and its dictionary (`dict/`, about 17 mb) split the text into words and look up how they are read. `lib/romaji.js` turns the readings into romaji. は is "wa" when it should be. を is "wo". へ is "e". っ, ん and ー are handled.
- the dictionary uses about 100 mb of memory while loaded. it unloads after 10 minutes of nothing.
- `plays.js` draws the plays column. `page.js` runs inside spotify's page: it reorders a playlist's songs as they arrive from spotify, and notices when a song has played for 30 seconds. for a sorted playlist it asks spotify for the whole list, 100 songs at a time.
- `history.html` reads the export and keeps only the number of plays per song.
- nothing is sent anywhere. it only runs on open.spotify.com. it does not know who you are and does not want to.

## limits

- **readings are guesses.** unusual names and poetic titles will sometimes be wrong. there is a fix button. it was mentioned.
- **chinese.** kanji alone cannot tell chinese from japanese. text with kana is treated as japanese. short kanji-only text, which is most names, is converted. longer kanji-only text with no kana is assumed to be chinese and left alone. this is a guess. it is usually right.
- **spotify redesigns its site sometimes.** the extension mostly looks at link addresses (`/track/`, `/artist/`, …), which rarely change. if spotify changes them anyway, this will need an update. the plays column and sorting depend on more of spotify's insides, so they will break first. nothing can be done about spotify.

## credits

kuromoji.js and its dictionary are © takuya asano and contributors, under the apache license 2.0. see `vendor/KUROMOJI-LICENSE.txt` and `vendor/KUROMOJI-NOTICE.md`. they did the hard part.
