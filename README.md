# CMF Arcade

Install CMF Doom and CMF GBC on a CMF Watch Pro 2 and transfer game data from your browser over Bluetooth.

| App | CMF Arcade | Watch app download |
| --- | --- | --- |
| CMF Doom | [Game data installer](https://dugantada.github.io/CMF-Arcade/#doom) | [Revision 6](https://dugantada.github.io/CMF-Arcade/games/CMF%20Doom.wp2app?v=6) |
| CMF GBC | [ROM uploader](https://dugantada.github.io/CMF-Arcade/#cmf-gbc) | [Version 27](https://dugantada.github.io/CMF-Arcade/games/CMF%20GBC.wp2app?v=27) |

## Setup

1. Follow the [FMC setup guide](https://fmc.tools/apps) for the Watch Pro 2 firmware and app loader.
2. Close Nothing X. Connect to [FMC](https://fmc.tools/) in Chrome or Edge with Web Bluetooth. Choose **Developer → Local build → Pick a file** and install the downloaded watch app.
3. Close the FMC tab. Open the app on your watch, then use **Connect watch** on its CMF Arcade page. Leave the Doom QR screen or the GBC library open during the transfer.
4. For Doom, choose **Install data**. For GBC, pick a .gb or .gbc ROM you have permission to use and choose a slot. The GBC uploader supports files up to 8 MiB, subject to free space on the watch.

## Source and licenses

- **CMF Doom** is distributed under the GNU General Public License, version 2. See the [full GPLv2 text](LICENSE), [corresponding source and build instructions for revision 6](source/cmf-doom-r6.zip), and [copyright and dependency notices](source/cmf-doom/NOTICE.txt). Game data has its own terms.
- **CMF GBC** uses the MIT-licensed TotalGB core. See the [TotalGB license](TotalGB-LICENSE.txt), [Watch SDK license](SDK-LICENSE.txt), and [v27 store source](https://github.com/DuGanTaDa/apps/tree/06a006bd5ee57e116c8f97bbb61d8c0f5aae3935/apps/cmf-gbc) and [FMC update](https://github.com/fmctools/apps/pull/169).

The root GPLv2 license identifies the terms for CMF Doom. The separate notices document the terms for their respective components.
