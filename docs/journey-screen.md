# Journey screen: layout, tokens, motion

The trip page (`app/(tabs)/(plans)/[id].tsx`) as it is built. Values are the
ones in the code; change them there, then here.

## Layout, top to bottom

| Block | Size and placement |
| --- | --- |
| Header | The screen draws its own bar over the map (the native header is off): a 44pt glass back disc, the title chip, a 44pt glass add disc, 16pt from the edges. The chip is a 44pt glass capsule with the trip name (15/600) over the status line (caption, tabular) and the travellers as up to three 24pt faces at its end. Tap morphs the chip into the travellers panel (below), long press opens the trip menu. |
| Map | 360pt tall, bleeds to both edges, bottom corners 28pt. Standard Apple map, own pin image anchored at the bottom centre, dashed route 1.5pt at 45% black. A vertical fade (background 70% to 0%) under the header keeps the title readable over sea. Drawn once as a snapshot; the live map is the fallback. |
| Entry tiles | `EntryGrid`, two in a row: Documents, Places to stay, Things to do, Expenses, in that order; a last one without a partner takes the whole row. Glass tile with the corner of a stop card (14), padding 12 vertical / 14 horizontal, 10pt apart. A door first: the icon (18) on its grey square (32, radius 10), the name (13/600), a chevron. Under it one grey line (`cardMeta`) with where the page stands: "5 filed", "1 of 3 booked", "7 · 1 booked", "643 EUR back", "Nothing booked yet". It looks the same in every state, nothing in it is bold: only the names are. Until the data is read it stays empty. It has room for about 22 characters and shrinks to 80 % before it is cut. A visa that the trip or the tracker could take over replaces the answer on Documents, with the flag in place of the icon; the one for the tracker not while the Tracking tab is switched off. 16pt before the timeline. |
| Timeline | A 2pt line at x = 13 inside a 28pt gutter, fading in over the first 4% and out over the last 4%. Each stop: a capsule connector ("Flight") 8pt above and below, then a 10pt black dot with a 2pt white ring beside the card. An 8pt grey dot closes the line. |
| Stop card | Glass, radius 14, padding 14 (`listCardStyles`, shared with the cards in Verlauf and Plan): flag and days badge on top, then city 17/600, country 15 grey, dates 13 grey and tabular. The card ends at the page's edge, in line with the tiles above it. Notes 13 tertiary, two lines. Chips underneath in a 6pt wrap. |
| AI suggestions | Same anatomy as a stop, dashed 1.5pt border instead of a surface, hollow dot. Header is a glass capsule with a chevron; chips are 999-radius capsules, black when active. |
| Bottom | 100pt of padding so the last card clears the floating tab bar. |

### Once the trip is over

Nothing is stored: a trip is past the day after its last one (`lib/tripPhase.ts`). The page keeps its build, with these differences:

| Block | What changes |
| --- | --- |
| Map | `TripRouteMap` instead of the dashed plan: a plain map picture with the route drawn over it as a solid white arc and red dots. The album's posters use the same component. |
| Under the map | `TripFacts`: three fact tiles (stops, distance as the crow flies, cost or countries). Dates and days stay in the title. The Expenses tile below counts its entries once all is settled, the sum stands here already. |
| Things to do | Hidden while empty. |
| AI suggestions | Gone, and not asked for. |

The day after, the app welcomes the trip back once with a small sheet over whatever tab it opened on: the poster and the way into the album (`app/landed/[id].tsx`, opened by `TripLandedGate`, `lib/tripLanded.ts`). In the Plan tab it moves from the list into the album.

Continuous corner curves everywhere (`borderCurve: 'continuous'`).

## The four pages behind the tiles

Documents, places to stay, things to do and expenses are built from the same parts, so they read as one app:

- **Top:** native header, the plus is always a menu. Under it a `PillRow` (people on documents, stops on the two others), "All" first. It runs to both screen edges and keeps the active pill in sight.
- **Offers** the app can fill come next as `OfferCard`: a visa for this trip, a visa the tracker does not count yet, a paid stay without an expense.
- **Groups** have a `SectionHead`: flag, city and dates, or a face and a name. "No stop" is the last group. Headings are never tappable, the pill does that.
- **Money** is a number and its code ("643 EUR"), never a sign. **A check** means booked; done is greyed without one.
- **A sheet** reads from top to bottom: the native title with the pencil beside it (the name of a place, the kind of anything with a long name), picture or map with the flag and country on it, a long name, `StatRow`, details, `LinkCard`s, then a red word. `SheetPage` is that frame. The form is the next page of the same sheet (`stop-info/`, `activity/`, `expense/` and `stay-option/` have their own `SheetStack`): the pencil slides it in, saving leads back with the new values. Nothing opens on top of it: it closes and hands over through `lib/accommodationBridge.ts`.
- **A form** has no heading over a card with one field, the placeholder names it ("Name, e.g. BER to KUL"). Over choices stands one noun: File, Kind, Person, Stop, Receipt. The kind is a `PillRow`; a stop or a person is a row with a menu (`StopRow`, `PickRow`), led by flag or face.
- **Symbols:** the compass (`ACTIVITIES_ICON`) is things to do as a whole, the sparkles are only what the AI suggests.

| Page | What is its own |
| --- | --- |
| Documents | Two tiles in a row, preview 4:5 with nothing laid over it, then the name and in grey the kind. iOS draws page one of a PDF as a picture (`FirstPage`, through expo-image); `Paper`, a grey sheet with the kind's icon, lies under it, stays if it fails and on Android. Under "All" one group per person, then "Shared", then "Without a name" for people who left. In a person's tab their own come first, a shared one says so in its grey line. Picking a file comes before the form. One document is a full page: edit and share on top, below the file its kind, whose it is and "Delete" (edit and delete on a friend's trip only for what you added). Editing changes name, kind and person, never the file; a receipt is edited with its expense. Empty: `EmptyState` inline over four `SlotCard`s. |
| Places to stay | The tile opens "All", a stop's sheet opens that stop. **All** (when more than one stop needs a bed or has places): the map of the things to do with a pin per place, then per stop the photo cards, a booked place alone with "Booked", a dashed `SlotCard` where there is nothing. A saved card opens its sheet, a booked or dashed one its stop's pill. Left out: stops that need no bed, stops that are over and went without, and on a friend's read-only trip stops without anything. **One stop**, saved: a 240 map (radius 20) with each price at its place and a glass plate with flag, city, check-in to check-out and the nights between, then the quiet heading with their number and one `PosterCard` per place over the full width (photo, name, price as a white tag). Booked: the same card at 240 opens the page, other saved places are folded under "Also saved". The plus searches on Airbnb (with the number of places seen) or adds one by hand; under "All" it works for the first stop that is not over and has no bed, and the form asks for the stop. A place filed with a link gets the picture that page names for previews (`useLinkPictures`); a photo or point is also filled in when the search comes across the listing (`withSeen`). Without a photo the card shows the map around the place, without a point it is a row: never a poster with nothing in it. What is listed is decided in `lib/stayPlan.ts` (`tripStays`, `shownPlaces`, `stopToFill`). |
| Things to do | A 240 map (radius 20) with the places, or the stops while no place has a point, and one `ActivityRow` per thing. The capsule says planned, booked or done; an idea says nothing. The price tile is there only if there is a price. |
| Expenses | The numbers (total, your part, back or owed), a grey line for other currencies, the quick field with the camera, "Settle up", then the days as `ExpenseRow`s. Alone on the trip there is no part, balance, payer or split anywhere (`betweenPeople` in `lib/expenseModel.ts`). The offer for a paid stay is decided in `lib/paidStays.ts`; it only fills in the form, and ends once a stay is filed at that stop. The stop of a new expense follows its date until one is picked. |

## Tokens

| Token | Value | Used for |
| --- | --- | --- |
| Radius, card | 14 | stop, suggestion and entry cards (`listCardStyles.shell`) |
| Radius, chip | 8 | days badge, visa and stay chips |
| Radius, capsule | 999 | connectors, title chip, AI pills and chips, avatars |
| Radius, map | 28 | bottom corners of the map |
| Gutter | 16 | page sides; 28pt timeline column inside |
| Card padding | 16 | stop and suggestion cards; entry cards 12/14 |
| Chip padding | 8 / 3 | every chip and badge, caption 600 |
| Surface | glass (`regular`) | cards and capsules on iOS 26; `Colors.surface` with a hairline `Colors.border` below that |
| Line | `Colors.primary` at 20% | timeline; `Colors.border` for the end dot and separators |
| Chip fill | colour at 8% (`+ '14'`) | days badge in primary, visa chips in their status colour; the stay chip on `surfaceSecondary` |
| Text | `text`, `textSecondary`, `textTertiary` | title and city; country, dates, subtitles; notes and placeholders |
| Shadows | none on glass | the title chip fallback carries the only drop shadow (0 2 8 at 12%) |

Colour is for meaning only: green, amber and red on visa and tax chips, red on destructive actions. Everything else is black and grey so the glass reads.

## Motion

| What | How |
| --- | --- |
| Header collapse | None: the header is fixed and transparent, the map scrolls under it. The title chip keeps its 44pt height and minimum width from the first frame so nothing shifts when the trip loads. |
| Text changes | `MorphText`: 150ms fade out, swap, 200ms fade in. Compared by string, so a re-render with the same text does not replay it. |
| Connectors | `FadeIn` 250ms on mount, `FadeOut` 150ms on unmount. |
| Reordering | Long press (200ms) with medium haptic lifts the card (`ScaleDecorator`); dates re-flow optimistically along the new order, then persist. |
| AI section | Chevron springs (damping 18, stiffness 200); the list grows and shrinks with a 280ms ease-in-out `LayoutAnimation`. Two skeleton cards while loading; one tappable card on error. |
| Taps | 0.75 opacity while pressed on cards, 0.6 on chips and rows. Light haptic on open, medium on drag and menus, success on save. |
| Tabs | System native tabs; the bar minimises on scroll down. |
| Travellers | The chip morphs like the Map tab's: width to screen minus 32, height to the row plus the panel, radius 22 to 26, 400ms bezier(0.4, 0, 0.2, 1) both ways. The title row stays put, the small faces fade out over the first 30 %, the panel (faces, invite, stop sharing or leave) fades in over the last 60 %. A tap anywhere else folds it back. |
| Sheets | Form sheets with a grabber. A page is never pushed while a sheet is up (see `accommodationBridge`). |

## Empty and loading

- No stops: plane emoji, "No stops yet", one line, the cloudy button. On a friend's trip the line names them and there is no button.
- Map: a tertiary spinner on `surfaceSecondary` until the snapshot exists.
- Suggestions: two skeleton cards (flag block and three bars in `Colors.border`).
