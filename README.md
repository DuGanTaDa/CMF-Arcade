# CMF Arcade

Transfer game data over Bluetooth from your browser. CMF Doom and CMF GBC support Watch Pro 2 and experimental Watch 3 Pro play.

| App | CMF Arcade | Watch app download |
| --- | --- | --- |
| CMF Doom | [Game data installer](https://dugantada.github.io/CMF-Arcade/#doom) | [Revision 12](https://dugantada.github.io/CMF-Arcade/games/CMF%20Doom.wp2app?v=12) |
| CMF GBC | [ROM uploader](https://dugantada.github.io/CMF-Arcade/#cmf-gbc) | [Version 1.4.2](https://dugantada.github.io/CMF-Arcade/games/cmf-gbc-1.4.2.wp2app) |

## Setup

1. Follow the [FMC setup guide](https://fmc.tools/apps) for your watch firmware and app loader.
2. Close Nothing X. Connect to [FMC](https://fmc.tools/) in Chrome or Edge with Web Bluetooth. Choose **Developer → Local build → Pick a file** and install the downloaded watch app.
3. Close the FMC tab. Open the app on your watch, then use **Connect watch** on its CMF Arcade page. Leave the Doom QR screen or the GBC library open during the transfer.
4. For Doom, choose **Install data**. For GBC, pick a .gb or .gbc ROM you have permission to use and choose a slot. The GBC uploader supports files up to 8 MiB, subject to free space on the watch.

## CMF GBC 1.4.2

Watch 3 Pro requires the universal build and a loader with direct display, app memory and file access. WP3 testing used the emulator. [Source and store submission](https://github.com/fmctools/apps/pull/280). Choose Crown Controls or Touch Only from the pause menu. Settings offers Full 2×, Scanline 2× and Fast mute at zero volume. Watch Pro 2 users can keep [v27](games/CMF%20GBC.wp2app) and its library. The universal build uses a different app ID from the standalone v27 download, so install it in a separate slot to preserve existing saves.

## CMF Doom revision 12

Use the same app and game data on Watch Pro 2 and Watch 3 Pro. WP3 support is experimental and requires an FMC loader with app memory, file access and direct display. Update in the same slot to keep your data. Speaker output requires a loader with audio support. Physical WP3 testing is pending.

**Crown Controls** — Turn with the crown. Hold the black rim at the top or bottom to move, or on either side to strafe. Tap anywhere in the game image to fire or hold for repeated shots. Swipe down to use a door or switch, left to change weapons, up for the menu, or diagonally from top right to bottom left for the map.

Choose **Touch Only** to play without the crown. Use the left edge to move forward or back, the right edge to strafe, and the bottom arrows to turn. Tap the center to fire. Tap the top left to use a door or switch and the top right to change weapons.

Swipe up from the bottom for the map. Swipe down from the top for help, then tap Doom Menu. Use the left arrows to navigate, tap the center to select and tap the top to go back.

## Source and licenses

- **CMF Doom** is distributed under the GNU General Public License, version 2. See the [full GPLv2 text](LICENSE), [corresponding source and build instructions for revision 12](source/cmf-doom-r12.zip), and [copyright and dependency notices](source/cmf-doom/NOTICE.txt). Game data has its own terms.
- **CMF GBC** uses the MIT-licensed TotalGB core. See the [TotalGB license](TotalGB-LICENSE.txt), [Watch SDK license](SDK-LICENSE.txt), and [v27 store source](https://github.com/DuGanTaDa/apps/tree/06a006bd5ee57e116c8f97bbb61d8c0f5aae3935/apps/cmf-gbc) and [FMC update](https://github.com/fmctools/apps/pull/169).

The root GPLv2 license identifies the terms for CMF Doom. The separate notices document the terms for their respective components.
