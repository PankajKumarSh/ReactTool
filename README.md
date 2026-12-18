# NoCode Studio

Build a real website (pages, live API data, login and sign-up) without writing code.

## Start
Double-click **index.html** (Chrome or Edge). You don't need to install anything. Your work saves automatically in the browser.

## How to use it
1. **＋ Add**: drag blocks onto the page, or click a block to add it. A block dropped straight onto the page gets its own section, so it isn't stuck to the edges. Move a block by dragging its **✥** handle.
2. **Click a block** to change it on the right. Double-click text to edit it directly on the page.
3. **🔌 Data**: Connect an API → ▶ Test → drag it onto the page. Use **⚡** in any text to show a field, like `{{item.title}}`.
4. **When clicked / When submitted**: add steps such as Go to page, Send to API, Log in, Show message, or Set memory.
   A form only delivers what people type once it has a step that sends it somewhere. Until then the editor shows a warning.
   - **📧 Email me the answers**: no server needed. Get a free access key at web3forms.com (type your email address and they email you the key), paste it into the step, then press **▶ Send a test email**.
   - **🔌 Send data to an API**: sends the answers to your own server.
5. **🔐 Login**: click "Set up login for me". Validation, token storage, protected pages, token refresh and logout are handled for you.
   For admin-only pages, open the page settings and choose **👑 Only certain roles**, then type the roles (for example `admin`). In demo mode the first account created is the admin.
6. **🧩 Reusable blocks** (like React components): select a block and press 🧩. It then appears in ＋ Add under "Your reusable blocks". Use it on as many pages as you like. Double-click any copy to edit it, and every copy changes. "Unlink this copy" turns one copy back into normal blocks.
7. **▶ Preview** lets you try the site for real. **🚀 Publish** downloads a single `.html` file you can upload to any web host.

## Good to know
- Anything inside a website, including an API key, can be seen by visitors. Keep secret keys on your server.
- Demo login mode stores accounts only in each visitor's browser. Switch to "My server API" before going live.
- Your server must allow requests from your website (CORS).
- The Web3Forms access key is safe to have inside your website: it can only send emails to you. Password fields are never emailed. Web3Forms is a separate free service with its own limits.
- APIs that send data (POST, PUT, PATCH, DELETE) only run from a button or form step, never by themselves when a page opens.
- Use the Computer, Tablet and Phone buttons at the top to check how each page looks on every screen size.
- Back up your work with ⋯ › Download project file.

## Put it online (free)
The studio itself is a plain static site with no build step, so any static host works.
- **Vercel**: import this repository at vercel.com/new. Choose Framework Preset "Other", leave the build command empty, and keep the root folder. Vercel then serves `index.html`.
- **A finished website**: press 🚀 Publish, rename the file to `index.html`, and drop it on Netlify Drop, GitHub Pages or any web host.
