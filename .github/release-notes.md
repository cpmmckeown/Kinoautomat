## Which file do I need?

- **Mac with Apple Silicon (M1 or later):** the `arm64` .dmg
- **Older Intel Mac:** the `x64` .dmg
- **Windows:** the `Setup` .exe installs it. The `Portable` .exe runs without installing.
- **Linux:** the .AppImage, or the .deb for Ubuntu and Debian

Not sure which Mac you have? Click the Apple menu, then **About This Mac**. If it says "Chip", get `arm64`. If it says "Processor" and "Intel", get `x64`.

## Opening it the first time

Kinoautomat is free and isn't signed with a paid certificate, so your computer will warn you about it. You should only have to do this once for each version you download. Only follow these steps for a copy downloaded from this page.

### On a Mac

1. **Move the app into Applications.** Open your Downloads folder in Finder, double-click the .dmg file, then drag Kinoautomat onto the Applications folder.
2. **Try to open it.** Double-click Kinoautomat in Applications. A message says it can't be opened, or that Apple couldn't check it. Click **Done** (or **OK**). Don't click **Move to Bin**.
3. **Open System Settings.** Click the Apple menu in the top-left corner and choose **System Settings**.
4. **Go to Privacy & Security.** It's in the left-hand sidebar. You may need to scroll the sidebar down to see it.
5. **Scroll down to Security.** On the right, scroll down to the **Security** heading. You'll see a line saying Kinoautomat was blocked.
6. **Click Open Anyway.** This button only appears for about an hour after step 2. If you can't see it, repeat step 2 and come back.
7. **Confirm.** Click **Open Anyway** (or **Open**) if you're asked again, and enter the password you use to log in to your Mac. These can come in either order.

**On macOS 14 (Sonoma) or older,** there's a quicker way: after step 1, hold **Control**, click Kinoautomat in Applications, choose **Open**, then click **Open** again.

**If it says Kinoautomat "is damaged and can't be opened",** that can be a stronger version of the same block. Open **Terminal** (in Applications, then Utilities), paste this line, press Return, then open Kinoautomat again:

```
xattr -dr com.apple.quarantine "/Applications/Kinoautomat.app"
```

### On Windows

1. **Double-click the file you downloaded.** If a blue "Windows protected your PC" box appears, click **More info**.
2. **Click Run anyway.** If Windows asks whether to allow the app, click **Yes**.
3. **Finish installing.** Kinoautomat will then be in your Start menu. (The Portable version just opens, with nothing to install.)

**If there's no "More info" or "Run anyway", or it's still blocked:**

1. Right-click the file you downloaded and choose **Properties**. At the bottom of the **General** tab, tick **Unblock** if it's there, click **OK**, and try again.
2. If that doesn't work, Smart App Control may be blocking it. Open **Start**, type **Windows Security** and open it. Go to **App & browser control**, then **Smart App Control settings**.
3. If it's on, the only way to run Kinoautomat is to choose **Off**, then open the file again. **Read this first:** Smart App Control protects your whole computer, not just from this app. Some versions of Windows can't turn it back on without being reset, and turning it back on may block Kinoautomat again.

**On a university or school computer,** you may not be able to change these settings. Ask your IT support, or use your own computer.
