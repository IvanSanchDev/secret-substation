# Secret Substation Patch Notes

What changed in each release of the site, newest first.

## 2.0 (December 15, 2026)

Project Sponsor (new)
- A Santa can ask the admins to buy their Node's gift: the new Project Sponsor box on the switchboard takes an Amazon link and an optional note. While it waits, the Santa can change it or withdraw it.
- Admins have a new Project Sponsor tab. Each request is a card with the Node, the Santa, the link and note, the Node's point of delivery (with Copy buttons) and the pair's chat.
- An admin claims a request before buying, then marks it Bought and sets the packet's status and pickup code there. "Release Claim" gives a claim up, "Undo bought" undoes a mistaken Bought, and "Send Project Back to Substation" returns a request to its Santa with a note they can read.
- Once a request is claimed, the packet's status and pickup code read "Handled by Project Sponsor" for the Santa (and for an admin covering the Node). The notes stay the Santa's.
- A Santa can ask to take back a claimed project, with an optional note, and cancel the ask. The card then says in red "Substation requesting to take back the project", and any admin answers with "Send Project Back to Substation" or "Keep Sponsorship" (with an optional note the Santa sees). After Keep Sponsorship the Santa can ask again.
- The tab opens with a summary table: how many projects each admin has claimed and bought, how many are unclaimed and how many were sent back. Cards are grouped as Waiting, Claimed (sorted by the admin who claimed them), Bought and Sent back, each with its own color.
- The header shows "Admin (n)" when requests are waiting for an admin.
- When a Node gets a new Santa (Switch, Take out, Wire in), a request that is still waiting or sent back is withdrawn. A claimed or bought one stays with the Node. The Take out window now lists what will happen as bullet points, including a reminder to cancel the Amazon order when one was placed.
- Nodes never see anything about a Project Sponsor request.

Chat
- Each message is one line: the name in its side's color (Substation red, Node green, Admins gold), then the message, with the time at the right. A small legend beside the Chat heading explains the colors.
- Admin messages show the admin's own name. Admins delete a message with a red x at the end of its row, and the "Message as admin" box starts one line high.

Admin page
- The tab bar stays under the top banner while the page scrolls.

Everywhere
- The site tells the Dark Reader browser extension to leave it alone, so its own dark theme, the lights and the status lamps keep their colors.

Behind the scenes
- One database change that only adds: a new table for Project Sponsor requests. Nothing existing is changed.

## 1.7 (December 14, 2026)

Gift limit
- The gift limit box in Settings is short, with a fixed "$" in front. It takes whole dollars from 1 to 999; empty it and save to clear the limit.
- The "Energy packets rated $N max" nameplate now carries the limit on the Home board, the switchboard, Nodes an admin covers and the sign-up pages. With no limit set it says $25. The separate "Gift limit:" note is gone.
- On the switchboard, the nameplate sits at the top right of "You are a Secret Substation", always.

Control Center
- The action icons show their name in a tooltip almost at once when you hover or tab to them.
- All three action icons fit side by side in the Actions column at full desktop width.
- After a Switch, the three changed rows show a "Switched" badge in the Secret Substation column. Hovering or tabbing to it names the previous Substation. The "Switched." notes are gone.
- The "Covering" badge also has a tooltip, naming the Substation the admin covers for. Badge tooltips open below the badge, so they never hide the name above.
- A Switch that cannot be made, because a Santa already shipped or an admin covers a packet, now shows the same table as a preview under a red "This switch cannot be made", with a red "Reason:" line naming who shipped or who covers which packet. There is no Yes button.

Everywhere
- The top banner and the hanging lights stay at the top of the window while the page scrolls.

Behind the scenes
- One database change that only adds: each packet remembers its previous Substation for the "Switched" badge. Removing a person from the roster clears any badge that names them.

## 1.6 (December 12, 2026)

Grid owner
- Ivan Sanchez is the grid's owner, above the other admins. No one can remove his admin rights or remove him from the roster, and other admins cannot rename him or reset his key.
- The Roster shows an "Owner" badge beside his name, and the controls that would change his access are not offered on his row.

Gift limit
- Admins can set a gift limit in the Settings section, on the same row as the grid code and energize date.
- When a limit is set, it replaces the fixed "$25 max" on the Home board, the switchboard and the sign-up pages. With no limit set, everything says $25 as before.

Control Center
- The row buttons are icons (plug, crossed plug, hand, two arrows, undo arrow), with the action's name when you hover or use a screen reader.
- After a Switch, all three changed rows say "Switched.", not only the row you started from.
- A Switch refused because an admin covers one of its packets now says so in the window, without reloading the page.

Chat
- The "Your Secret Substation changed" line on the Chat tab shows right away when the page opens.

Behind the scenes
- Switch, Wire in and Take out check that you are still an admin at the moment the change is saved, and two changes landing in the same instant can no longer mix up each other's steps.
- Each release now makes browsers load the new version of the site's files instead of an old saved copy.
- No database changes.

## 1.5 (December 8, 2026)

Switch in the Control Center
- Admins can give a Node a new Secret Substation: press Switch on that Node's row and pick the new Substation from the list.
- The draw stays one loop, so a switch always changes exactly three pairs, the fewest possible. Before anything changes, a window shows the three changes as a table: Node, Old Substation, New Substation.
- Switch shows on a Node's row while that Node's own packet is Generating and no admin covers it. If a packet in the switch has already shipped or is covered, the window says why and nothing changes.

Confirm windows
- Every Control Center confirm (Wire in, Take out, Take over, Hand back and Switch) now opens in a window in the middle of the screen instead of the narrow Actions column. If an action is refused, the reason shows in the window.

When your Secret Substation changes
- When a Node gets a new Secret Substation (through Switch, Take out or Wire in), their chat with their Substation starts fresh and they see "Your Secret Substation changed" on their switchboard and on the Chat tab until they press OK. They never see who the new Substation is.
- The Take out and Wire in confirms now say that this Node's chat is cleared and that they are told.

Test site
- Demo Nodes are named without "(demo)".

Behind the scenes
- Editing a person checks that you are still an admin at the moment the change is saved.
- One new database column for the changed line; nothing existing changes.

## 1.4 (December 6, 2026)

Email Reminders
- Admins have a new Email Reminders tab next to Control Center, with three sections: Still Generating, Unread Chats and Not Answered Yet.
- Each section has a Subject and a Message you can edit. Save keeps your words for all admins until someone edits them again or presses Reset to default.
- Each section lists who would get the reminder, with their email. A missing or invalid address shows in red with the words No email or (not valid): that person gets no reminder.
- Open in Outlook starts an email with everyone in Bcc, using the subject and message as they are in the boxes. Copy addresses and Copy message copy them for pasting.
- The reminder buttons above the Control Center table are gone; they live in the new tab.

Roster
- Add Node now opens a small form with the name and an optional email address.
- Paste addresses is now Change/Edit Roster: paste one line per person, a name alone or a name and an address. Known names get their address; a name alone leaves a saved address as it is.
- Names that are not on the roster yet are listed first, each with a checkbox, so you choose which to add as new Nodes. Lines that could not be used stay in the box with a note saying why.
- Resetting someone's switching key also clears their email address.

Your switchboard
- Your email address now shows on your switchboard summary with your nameplate data. Only you and the admins see it.

Behind the scenes
- Tidying up with no visible change: one shared admin check on the server and simpler code for roster saves and reminder texts.

## 1.3 (December 5, 2026)

Chat
- A new Chat page lets you talk with your Node and with your Secret Substation. Your Secret Substation stays anonymous: their messages read "Substation".
- After a Santa reveals their Node, they can chat with them. Your Node sees your messages as "Substation", never your name.
- The Chat button in the header shows how many messages you have not read, and it refreshes on every page while you are signed in.
- Enter sends a message; Shift+Enter adds a new line.
- If your Node or your Secret Substation changes, the chat stays with the Node.

Email address
- The Yes form now asks for your email address, with your nameplate data, so the admins can send you reminders. Only you and the admins see it.
- Admins can add or change addresses on the Roster: one by one with Edit email, or many at once with Paste addresses (two columns copied from Excel work).
- If you answered No, you no longer have a place to change your own address; an admin can change it on the Roster.

Admins
- In Chat, admins also see All chats: every pair with real names, side by side with their own chats on a wide screen. Admins can post as "Admin (name)" and remove a message, which then reads "Removed by an admin." for everyone.
- The Control Center has Email reminders: Still Generating, Unread chat and, before the draw, Not answered yet. Each opens a ready email in Outlook with the people in Bcc, and Copy addresses copies them.
- The Control Center's Address column is half again as wide.
- Undo draw says how many chat messages it would delete.

Behind the scenes
- A lot of tidying up with no visible change: one way to send requests, the header and the Control Center, and safer tools for publishing the site, archiving releases and running the tests offline.
- Lists of names now sort the same way everywhere, ignoring accents.

## 1.2 (December 3, 2026)

Finding your Amazon locker
- On the Yes form, type a city or ZIP under Find a locker near and press Show lockers: a map shows an Amazon Locker near that place.
- Open the full search in Google Maps lists every locker around it with names and addresses. Copy the one you want into the fields. The page never asks where you are.

Joining late and dropping out
- After the grid is energized, someone who was not in the loop can still say Yes, and an admin can wire them in. Nobody's Node notices.
- If someone has to drop out, an admin can take them out of the loop: their Secret Substation sends to their Node instead.
- If your Node changes, your switchboard says so and shows Reveal again.

Your switchboard
- The header shows who is signed in.
- The switchboard is wider on a computer screen.

Admins
- The Control Center always shows the Secret Substation, Status and Pickup code columns, sorts and filters by status, and is wider, with more room for the nameplate data.
- An admin can take over as Secret Substation for any Node, for example when the Santa has stopped answering, and hand it back later. Covered Nodes show on the admin's own switchboard.
- On the Home board, signed-in admins see who each packet is from. Everyone else sees the board as before.

## 1.1 (December 2, 2026)

Energizing the grid
- On the draw date an admin presses Energize the grid. Everyone who said Yes is wired into one loop at random: each person is a Secret Substation for one Node, and nobody draws themselves.
- The grid needs at least 4 people who said Yes, so nobody can work out their Secret Substation by elimination.
- Undo draw is there in case someone was missed, but only until the first Secret Substation reveals their Node.

Your switchboard after the draw
- Press Reveal your Node to see who you send to: their nameplate data and their point of delivery. If your Node changes their entries later, you see an Updated mark with the date.
- Move your energy packet through Generating (shopping), In Transmission (shipped) and Delivered (in the locker), and add the pickup code and a note for your Node.
- As a Node you see how your packet is going, the pickup code and any note. When you have it, press I received it: the packet shows Received. Only the Node can mark it Received.
- You can still edit your own entries; your Secret Substation sees the change.

Grid status board
- After the draw it lists every Node with a lamp for their packet: green Generating, yellow In Transmission, red Delivered, and a Christmas rainbow once Received, with a count for each.
- Secret Substations are still never shown on the board.

Admins
- The Control Center shows every answer and entry and, after the draw, each Node's Secret Substation, packet status and pickup code. Roster and Control Center are tabs.
- Close season clears the year's answers, entries, pairings and dates after Christmas, so the same group can play again next year. Names and switching keys stay.

Look and feel
- Snow falls behind the page and settles in a snow bank at the bottom (it stands still if your computer has animations turned off).
- "ManyHats Studios™ Presents" above the board's title.
- A Home button opens the grid status board. The button of the screen you are on is red, the others green.
- About is now its own page instead of a pop-up.

## 1.0 (December 1, 2026)

Getting on the grid
- Enter the grid code from the invite once. This browser remembers it.
- Pick your name from the list and set a switching key (4 to 6 digits). On another phone or computer, pick your name and enter the same key.
- Forgot your key? Ask an admin to reset it, then set a new one.

Signing up
- Choose Yes to join the exchange, or No to stay locked out, tagged out. You can change your answer until the grid is energized.
- With Yes, add your nameplate data (three fun facts or things you like) and your point of delivery (the Amazon locker your energy packet should go to).
- Your locker and nameplate data are seen only by you, your Secret Substation (picked at random from the group) and the admins who run the exchange. Energy packets are rated $25 max.

Grid status board
- Shows everyone who has joined, how many have not answered yet, and the date the grid energizes.
- Secret Substations are never shown on the board.

Admins
- Admins keep the roster, reset switching keys, and set the grid code and the draw date.
