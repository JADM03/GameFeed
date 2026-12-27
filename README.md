<img src="mobile/assets/icon.png" alt="" width="96">

# GameFeed

[![Tests](https://github.com/JADM03/GameFeed/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/JADM03/GameFeed/actions/workflows/test.yml)
[![Version](https://img.shields.io/github/v/release/JADM03/GameFeed?label=version&color=8bc53f)](https://github.com/JADM03/GameFeed/releases/latest)
![Android 7+](https://img.shields.io/badge/Android-7%2B-3ddc84?logo=android&logoColor=white)

**English** · [Español](README.es.md)

**A TikTok-style app that only shows Steam trailers.** You swipe, you see a new game and, if you like it, you save it or drop it into a cart to buy it on Steam.

**[⬇ Download the APK for Android](https://github.com/JADM03/GameFeed/releases/latest)** · [how to install it](#install-it-on-android)

<p align="center"><img src="docs/demo.webp" alt="Swiping through trailers, posting a comment, liking a game, adding it to the cart and opening the cart" width="300"></p>

## Why

Steam has a huge number of games, but to discover one I nearly always have to go looking for it. I wanted the opposite: games that come to me, on video and in seconds, while buying them still happens in the official store. I built it as a mobile development portfolio project.

Three decisions that define it:

- **The feed needs no server.** It is a static file that GitHub Actions builds every 6 hours, and the phone itself works out the order.
- **It costs 0.** GitHub and Firebase's free plan are enough, because the app asks whether anything has changed before reading it again.
- **More than 1,400 tests** across the app, the Firestore rules and the catalog, passing on every push.

Built with React Native, Expo, TypeScript and Firebase.

## What it does

- **Full-screen trailer feed.** Tap to pause, double tap to like, hold one side to play at 2x, hold the centre for a menu with speed, full screen and "Not interested". There is a progress bar, pinch to zoom, and turning the phone sideways opens the trailer full screen.
- **"For you" and "Discover".** The first time, you choose your genres and "For you" starts with them; after that it is ordered by what you watch. "Discover" deliberately goes for genres you don't usually see.
- **Hidden gems.** Very well reviewed games that few people have played. They have their own category and a reserved place in "For you", so it is not only best sellers.
- **Wishlist and Steam Deck.** Games that are not out yet take you to their Steam page to wishlist them, and the game page says whether a game works on Steam Deck.
- **Game page.** Description, screenshots, developer, publisher and the price in your region, asked to Steam on the spot.
- **Search.** Looks in the catalog and in the Steam store at the same time. Tapping a result opens a feed with that game and similar ones.
- **Saved games and folders.** To put games aside without buying them.
- **Cart and "Add all".** Steam has no public API to fill its cart, so the app takes you to the official store, game by game, in a built-in browser. It never touches your Steam session.
- **Profile, likes, comments and chat.** Accounts with a verified email choose a unique username, like and comment on games, and talk one to one, with blocking.
- **Reports and moderation.** Comments and messages can be reported; three reports fold a comment until a moderator reviews it from the app. Hate speech is covered by default.
- **Your account is yours.** You can delete it from Settings, with all its data. There are no ads or tracking tools.
- **Region and language.** Prices in 13 regions, and the app in English and Spanish.

## How it works

```
Steam (public store endpoints)
        │
GitHub Actions, every 6 h  ──►  catalog and prices as JSON  ──►  GitHub Pages
                                                                     │
Expo app  ◄──────────────────────────────────────────────────────────┘
 ├─ downloads the catalog and keeps it on the phone
 ├─ orders the feed on the phone itself
 ├─ plays the trailers from Steam's CDN
 └─ Firebase: account, cart, saved games, names, likes, comments and chat
```

Some decisions worth explaining:

- **The feed does not read from Firestore.** The database only holds what is yours and what is social, so scrolling costs nothing.
- **Personalisation lives on the phone.** Every trailer watched to the end, repeated or skipped moves some weights per genre. Part of the feed is always kept for things outside your taste.
- **No erotic games.** The catalog leaves out games with Steam's sexual content warnings and those the community tags that way, and live search makes the same check. It is not perfect: players vote the tags, sometimes as a joke.
- **The APK builds itself.** Pushing a version tag makes GitHub Actions run the tests, sign the app and publish it in Releases.

More detailed notes, in Spanish: [design](docs/diseno.md), [the catalog](docs/catalogo.md), [installing and trying it](docs/instalar.md), [Firebase setup](docs/firebase-setup.md) and [Android releases](docs/android-release.md).

## Install it on Android

1. From your phone, download `GameFeed-x.y.z.apk` from the [latest release](https://github.com/JADM03/GameFeed/releases/latest). It needs Android 7 or later.
2. Open it and allow the app you opened it from to install unknown apps.
3. If Play Protect does not recognise it, tap "More details" → "Install anyway". That is because it does not come from Google Play.

There is no installable version for iPhone, because Apple's developer account is paid. There it runs with Expo Go.

## Run it

You need Node.js 22.

```powershell
git clone https://github.com/JADM03/GameFeed.git
cd GameFeed/mobile
npm ci
npx expo start --tunnel
```

Scan the QR code with Expo Go. On the web the app starts, but trailers do not play yet.

## Tests

- App: `cd mobile && npx jest` and `npx tsc --noEmit`
- Catalog: `cd ingest && npm test`
- Firestore rules: `cd firebase && npm test` (needs Java 21)

## Next

- Price drop alerts.

## Legal notice

GameFeed is an independent project. It is not affiliated with, sponsored or endorsed by Valve Corporation. Steam and the Steam logo are trademarks and/or registered trademarks of Valve Corporation in the U.S. and/or other countries. Game trailers, images and names belong to their respective owners.
