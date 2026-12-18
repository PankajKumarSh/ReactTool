/* NoCode Studio — block library (the left "Add" panel) and starter templates. */
(function () {
  'use strict';

  /* ---------- tiny kit for building block trees ---------- */
  const rid = () => 'n' + Math.random().toString(36).slice(2, 9);
  const n = (type, props, style, children, extra) => {
    const o = { id: rid(), type, props: props || {}, style: style || {} };
    if (children) o.children = children;
    return Object.assign(o, extra || {});
  };
  const K = {
    n,
    box: (children, props, style) => n('box', Object.assign({ layout: 'stack', gap: 16 }, props), style, children || []),
    section: (children, style, props) => n('box', Object.assign({ layout: 'stack', gap: 20, boxed: true, tag: 'section' }, props), Object.assign({ padding: 64 }, style), children || []),
    row: (children, props, style) => n('box', Object.assign({ layout: 'row', gap: 20 }, props), style, children || []),
    grid: (cols, children, props, style) => n('box', Object.assign({ layout: 'grid', columns: cols, gap: 20 }, props), style, children || []),
    card: (children, style, props) => n('box', Object.assign({ layout: 'stack', gap: 10 }, props), Object.assign({ bg: 'var(--nb-surface)', padding: 22, radius: 16, border: true, shadow: 's' }, style), children || []),
    heading: (text, level, style) => n('heading', { text, level: level || 2 }, style),
    text: (text, style, props) => n('text', Object.assign({ text }, props), style),
    button: (text, actions, props, style) => n('button', Object.assign({ text, variant: 'primary', size: 'm' }, props), style, null, { actions: actions || [] }),
    image: (src, props, style) => n('image', Object.assign({ src, alt: '', height: 220, fit: 'cover' }, props), Object.assign({ radius: 12 }, style)),
    badge: (text, color, style) => n('badge', { text, color: color || 'primary' }, style),
    alert: (text, kind, style) => n('alert', { text, kind: kind || 'info' }, style),
    divider: () => n('divider'),
    spacer: h => n('spacer', { height: h || 32 }),
    input: (label, name, kind, props) => n('input', Object.assign({ label, name, kind: kind || 'text', placeholder: '' }, props)),
    form: (children, actions, props, style) => n('form', Object.assign({ reset: true }, props), style, children || [], { actions: actions || [] }),
    list: (source, children, props, style, actions) => n('list', Object.assign({ source: source || '', layout: 'grid', columns: 3, gap: 20, limit: 12 }, props), style, children || [], { actions: actions || [] }),
    table: (source, props, actions) => n('table', Object.assign({ source: source || '', columns: [], limit: 20 }, props), {}, null, { actions: actions || [] }),
    navbar: (brand, props) => n('navbar', Object.assign({ brand, showAuth: true, sticky: true }, props)),
    show: (node, when, rule) => { node.show = Object.assign({ when }, rule || {}); return node; }
  };

  const loginForm = () => K.form([
    K.input('Email', 'email', 'email', { placeholder: 'you@example.com', required: true }),
    K.input('Password', 'password', 'password', { placeholder: 'Your password', required: true }),
    K.button('Log in', [], { full: true, busyText: 'Logging in…' })
  ], [{ type: 'login' }]);

  const signupForm = () => K.form([
    K.input('Full name', 'name', 'text', { placeholder: 'Your name', required: true, minLength: 2 }),
    K.input('Email', 'email', 'email', { placeholder: 'you@example.com', required: true }),
    K.input('Password', 'password', 'password', { placeholder: 'At least 8 characters', required: true, minLength: 8 }),
    K.input('Confirm password', 'confirmPassword', 'password', { placeholder: 'Type it again', required: true, match: 'password' }),
    K.input('I agree to the terms and privacy policy', 'terms', 'checkbox', { required: true }),
    K.button('Create account', [], { full: true, busyText: 'Creating account…' })
  ], [{ type: 'signup' }]);

  const genericCard = () => K.card([
    K.image('{{item.image || item.thumbnail}}', { height: 170 }),
    K.heading('{{item.title || item.name}}', 3),
    K.text('{{item.description || item.body || item.email | truncate:110}}', {}, { muted: true })
  ]);

  /* ---------- blocks shown in the "Add" panel ---------- */
  const PRESETS = [
    { group: 'Ready-made sections', key: 'hero', icon: '🌅', name: 'Hero banner', desc: 'Big title, text and button', make: () => K.section([
      K.heading('A big, bold headline', 1),
      K.text('One or two sentences that explain what you offer and why it matters.', { fontSize: 19, maxWidth: 640 }, { muted: true }),
      K.row([K.button('Get started', [], { size: 'l' }), K.button('Learn more', [], { size: 'l', variant: 'outline' })], { justify: 'center', gap: 12, stack: false })
    ], { padding: 96 }, { align: 'center' }) },
    { group: 'Ready-made sections', key: 'features', icon: '✨', name: 'Features', desc: '3 columns with icons', make: () => K.section([
      K.heading('Why people love us', 2, { align: 'center' }),
      K.grid(3, ['⚡|Fast|Everything loads in a blink.', '🔒|Secure|Your data is protected.', '💬|Helpful|Real people ready to help.'].map(s => {
        const [i, t, d] = s.split('|');
        return K.card([K.text(i, { fontSize: 30 }), K.heading(t, 3), K.text(d, {}, { muted: true })]);
      }))
    ]) },
    { group: 'Ready-made sections', key: 'cta', icon: '📣', name: 'Call to action', desc: 'Colored band with a button', make: () => K.section([
      K.heading('Ready to begin?', 2),
      K.text('Join thousands of happy people today.', { fontSize: 18 }),
      K.button('Sign up free', [], { size: 'l', variant: 'white' })
    ], { bg: 'var(--nb-primary)', color: '#ffffff', padding: 72 }, { align: 'center' }) },
    { group: 'Ready-made sections', key: 'stats', icon: '📊', name: 'Numbers row', desc: '4 big numbers', make: () => K.section([
      K.grid(4, ['10k+|Happy users', '250|Cities', '24/7|Support', '4.9★|Rating'].map(s => {
        const [a, b] = s.split('|');
        return K.box([K.heading(a, 2, { color: 'var(--nb-primary)' }), K.text(b, {}, { muted: true })], { align: 'center', gap: 4 });
      }))
    ], { padding: 48 }) },

    { group: 'Layout', key: 'section', icon: '▭', name: 'Section', desc: 'A full-width area', make: () => K.section([K.heading('New section', 2), K.text('Add blocks inside this section.')]) },
    { group: 'Layout', key: 'columns', icon: '◫', name: 'Two columns', desc: 'Side by side', make: () => K.row([K.box([K.heading('Left side', 3), K.text('Put anything here.')]), K.box([K.heading('Right side', 3), K.text('And here.')])], { align: 'start', gap: 32 }) },
    { group: 'Layout', key: 'grid', icon: '▦', name: 'Grid of cards', desc: '3 cards in a row', make: () => K.grid(3, [1, 2, 3].map(i => K.card([K.heading('Card ' + i, 3), K.text('Short description.', {}, { muted: true })]))) },
    { group: 'Layout', key: 'card', icon: '🗂', name: 'Card', desc: 'A box with a shadow', make: () => K.card([K.heading('Card title', 3), K.text('Some text inside the card.', {}, { muted: true })]) },
    { group: 'Layout', key: 'box', icon: '▢', name: 'Empty box', desc: 'Group blocks together', make: () => K.box([]) },

    { group: 'Basic', key: 'heading', icon: 'H', name: 'Heading', desc: 'A title', make: () => K.heading('Your heading', 2) },
    { group: 'Basic', key: 'text', icon: '¶', name: 'Text', desc: 'A paragraph', make: () => K.text('Write something here. Double-click on the page to edit text directly.') },
    { group: 'Basic', key: 'button', icon: '⬭', name: 'Button', desc: 'Clickable button', make: () => K.button('Click me') },
    { group: 'Basic', key: 'link', icon: '🔗', name: 'Link', desc: 'Text link', make: () => K.button('Read more', [], { variant: 'link' }) },
    { group: 'Basic', key: 'image', icon: '🖼', name: 'Image', desc: 'Picture from a link', make: () => K.image('https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=1200&q=70', { alt: 'Picture', height: 280 }) },
    { group: 'Basic', key: 'badge', icon: '🏷', name: 'Badge', desc: 'Small label', make: () => K.badge('New') },
    { group: 'Basic', key: 'alert', icon: '💡', name: 'Message box', desc: 'Info / warning box', make: () => K.alert('Helpful information for your visitors.') },
    { group: 'Basic', key: 'divider', icon: '—', name: 'Divider', desc: 'A thin line', make: () => K.divider() },
    { group: 'Basic', key: 'spacer', icon: '↕', name: 'Spacer', desc: 'Empty space', make: () => K.spacer(40) },
    { group: 'Basic', key: 'video', icon: '▶', name: 'Video', desc: 'YouTube or video file', make: () => K.n('video', { url: '' }) },
    { group: 'Basic', key: 'html', icon: '</>', name: 'Custom HTML', desc: 'For embeds (maps etc.)', make: () => K.n('html', { html: '<div style="padding:16px;border:1px dashed #ccc;border-radius:8px">Paste embed code here</div>' }) },

    { group: 'Navigation', key: 'navbar', icon: '🧭', name: 'Menu bar', desc: 'Logo + page links + login', zone: 'header', make: () => K.navbar('My Site') },
    { group: 'Navigation', key: 'footer', icon: '⎽', name: 'Footer', desc: 'Bottom of every page', zone: 'footer', make: () => K.section([
      K.row([K.text('© ' + new Date().getFullYear() + ' My Site. All rights reserved.', {}, { muted: true }), K.text('Made with NoCode Studio', { fontSize: 14 }, { muted: true })], { justify: 'between' })
    ], { padding: 28, bg: 'var(--nb-surface)', css: 'border-top:1px solid var(--nb-border)' }) },

    { group: 'Data (connect an API)', key: 'cards', icon: '🃏', name: 'Card list', desc: 'Repeats a card for every item', make: () => K.list('', [genericCard()]) },
    { group: 'Data (connect an API)', key: 'table', icon: '▤', name: 'Table', desc: 'Rows and columns', make: () => K.table('') },
    { group: 'Data (connect an API)', key: 'search', icon: '🔎', name: 'Search box', desc: 'Filters a list as you type', make: () => K.input('', 'search', 'text', { placeholder: 'Search…', saveTo: 'search' }) },
    { group: 'Data (connect an API)', key: 'datatext', icon: '⚡', name: 'Data text', desc: 'Shows one value from data', make: () => K.text('Value: {{api.mydata.title}}') },

    { group: 'Forms & login', key: 'login', icon: '🔐', name: 'Login form', desc: 'Email + password, ready', make: () => loginForm() },
    { group: 'Forms & login', key: 'signup', icon: '📝', name: 'Sign-up form', desc: 'With validation, ready', make: () => signupForm() },
    { group: 'Forms & login', key: 'contact', icon: '✉', name: 'Contact form', desc: 'Name, email, message', make: () => K.form([
      K.input('Your name', 'name', 'text', { required: true }),
      K.input('Email', 'email', 'email', { required: true }),
      K.input('Message', 'message', 'textarea', { required: true, minLength: 10 }),
      K.button('Send message', [], { busyText: 'Sending…' })
    ], [], { successText: 'Thanks {{form.name}}! We will reply soon.' }) },
    { group: 'Forms & login', key: 'form', icon: '🧾', name: 'Empty form', desc: 'Add your own fields', make: () => K.form([K.input('Field', 'field', 'text'), K.button('Submit')]) },
    { group: 'Forms & login', key: 'f-text', icon: '⌨', name: 'Text field', desc: 'One line of text', make: () => K.input('Label', 'field', 'text', { placeholder: 'Type here…' }) },
    { group: 'Forms & login', key: 'f-email', icon: '@', name: 'Email field', desc: 'Checks the format', make: () => K.input('Email', 'email', 'email', { required: true }) },
    { group: 'Forms & login', key: 'f-pass', icon: '🔑', name: 'Password field', desc: 'Hidden typing', make: () => K.input('Password', 'password', 'password', { required: true, minLength: 8 }) },
    { group: 'Forms & login', key: 'f-num', icon: '#', name: 'Number field', desc: 'Only numbers', make: () => K.input('Quantity', 'quantity', 'number') },
    { group: 'Forms & login', key: 'f-area', icon: '☰', name: 'Long text', desc: 'Several lines', make: () => K.input('Message', 'message', 'textarea') },
    { group: 'Forms & login', key: 'f-select', icon: '▾', name: 'Dropdown', desc: 'Pick from a list', make: () => K.input('Choose one', 'choice', 'select', { options: 'Option 1\nOption 2\nOption 3' }) },
    { group: 'Forms & login', key: 'f-check', icon: '☑', name: 'Checkbox', desc: 'Yes / no', make: () => K.input('I agree', 'agree', 'checkbox') },
    { group: 'Forms & login', key: 'f-date', icon: '📅', name: 'Date field', desc: 'Calendar picker', make: () => K.input('Date', 'date', 'date') }
  ];

  /* ---------- project skeleton ---------- */
  const pid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function baseProject(name) {
    return {
      id: pid(), name: name || 'My Website', version: 1, created: Date.now(),
      theme: { primary: '#4f46e5', bg: '#f8fafc', surface: '#ffffff', text: '#0f172a', muted: '#64748b', border: '#e2e8f0', font: 'inter', radius: 12, currency: 'INR', favicon: '🌐', title: '' },
      pages: [],
      layout: { header: [], footer: [] },
      apis: [],
      backend: { baseUrl: '', apiKey: '', keyIn: 'header', keyName: 'x-api-key' },
      auth: { enabled: false, mode: 'demo', loginUrl: '', signupUrl: '', meUrl: '', refreshUrl: '', tokenPath: '', userPath: '', refreshPath: '', headerName: 'Authorization', headerPrefix: 'Bearer ', loginPage: '', signupPage: '', afterLogin: '', afterLogout: '' },
      variables: [{ name: 'search', initial: '', remember: false }]
    };
  }
  const page = (id, name, path, children, extra) => Object.assign({ id, name, path, access: 'public', inMenu: true, children: children || [] }, extra || {});
  const footer = brand => K.section([
    K.row([K.text('© ' + new Date().getFullYear() + ' ' + brand + '. All rights reserved.', {}, { muted: true }), K.text('Built with NoCode Studio', { fontSize: 14 }, { muted: true })], { justify: 'between' })
  ], { padding: 28, bg: 'var(--nb-surface)', css: 'border-top:1px solid var(--nb-border)' });

  function authPages(p, opts) {
    opts = opts || {};
    const login = page('pg_login', 'Log in', '/login', [K.section([
      K.card([
        K.heading('Welcome back 👋', 2),
        K.text('Log in to continue.', {}, { muted: true }),
        opts.loginForm || loginForm(),
        opts.loginHint || K.alert('Demo mode: create an account on the Sign-up page first, then log in here.', 'info'),
        p.auth.mode === 'api' && !opts.signup ? K.spacer(1) : K.row([K.text('New here?', {}, { muted: true }), K.button('Create an account', [{ type: 'go', page: 'pg_signup' }], { variant: 'link' })], { gap: 8, stack: false })
      ], { padding: 32, maxWidth: 460, center: true, width: 'full' })
    ], { padding: 72 })], { access: 'loggedOut', inMenu: false });
    const out = [login];
    if (opts.signup !== false) out.push(page('pg_signup', 'Sign up', '/signup', [K.section([
      K.card([
        K.heading('Create your account', 2),
        K.text('It takes less than a minute.', {}, { muted: true }),
        signupForm(),
        K.row([K.text('Already have an account?', {}, { muted: true }), K.button('Log in', [{ type: 'go', page: 'pg_login' }], { variant: 'link' })], { gap: 8, stack: false })
      ], { padding: 32, maxWidth: 500, center: true, width: 'full' })
    ], { padding: 64 })], { access: 'loggedOut', inMenu: false }));
    return out;
  }

  /* ---------- Job portal (sample data, demo login) ---------- */
  const JOBS = [
    { id: 1, title: 'Junior Clerk Recruitment 2026', department: 'State Revenue Department', category: 'Clerical', posts: 1250, qualification: '12th pass', location: 'All districts', salary: '₹19,900 – ₹63,200', ageLimit: '18 – 40 years', fee: '₹500 (General), ₹250 (Reserved)', lastDate: '2027-01-31', description: 'Applications are invited for Junior Clerk posts in district offices. Selection is through a written exam followed by a typing test. Candidates must know basic computer operation.' },
    { id: 2, title: 'Police Constable (Male & Female)', department: 'State Police Department', category: 'Police', posts: 4800, qualification: '10th pass', location: 'All districts', salary: '₹21,700 – ₹69,100', ageLimit: '18 – 25 years', fee: '₹400', lastDate: '2027-01-15', description: 'Recruitment of constables. Selection includes a written test, physical standards test, physical efficiency test and medical examination.' },
    { id: 3, title: 'Staff Nurse', department: 'District Health Mission', category: 'Medical', posts: 640, qualification: 'B.Sc Nursing / GNM', location: 'District hospitals', salary: '₹35,400 – ₹1,12,400', ageLimit: '21 – 40 years', fee: '₹300', lastDate: '2027-02-10', description: 'Staff Nurse posts in government hospitals. Registration with the State Nursing Council is mandatory. Merit-based selection with an interview.' },
    { id: 4, title: 'Assistant Engineer (Civil)', department: 'Public Works Department', category: 'Engineering', posts: 210, qualification: 'B.E. / B.Tech (Civil)', location: 'State capital', salary: '₹56,100 – ₹1,77,500', ageLimit: '21 – 35 years', fee: '₹600', lastDate: '2027-02-28', description: 'Assistant Engineer posts for road and building projects. Selection through a preliminary exam, main exam and interview.' },
    { id: 5, title: 'Primary School Teacher', department: 'School Education Department', category: 'Teaching', posts: 9000, qualification: 'Graduate + D.El.Ed / B.Ed', location: 'All blocks', salary: '₹35,400 – ₹1,12,400', ageLimit: '21 – 40 years', fee: '₹500', lastDate: '2027-01-20', description: 'Large-scale recruitment of primary teachers. Teacher Eligibility Test (TET) qualified candidates can apply.' },
    { id: 6, title: 'Probationary Officer', department: 'Public Sector Bank (sample)', category: 'Banking', posts: 1500, qualification: 'Any graduate', location: 'Across India', salary: '₹48,480 – ₹85,920', ageLimit: '20 – 30 years', fee: '₹850 (General), ₹175 (Reserved)', lastDate: '2027-01-25', description: 'Probationary Officer posts. Selection through prelims, mains, group discussion and interview.' },
    { id: 7, title: 'Technician Grade III', department: 'Railway Recruitment (sample)', category: 'Railway', posts: 3200, qualification: '10th + ITI', location: 'Zonal railways', salary: '₹19,900 – ₹63,200', ageLimit: '18 – 33 years', fee: '₹500', lastDate: '2027-03-05', description: 'Technician posts in various trades. Computer-based test followed by document verification and medical exam.' },
    { id: 8, title: 'Forest Guard', department: 'Forest Department', category: 'Forest', posts: 820, qualification: '12th pass (Science)', location: 'Forest divisions', salary: '₹21,700 – ₹69,100', ageLimit: '18 – 27 years', fee: '₹350', lastDate: '2027-02-18', description: 'Forest Guard posts. Includes a walking test of 25 km for men and 14 km for women within 4 hours.' }
  ];

  function jobPortal() {
    const p = baseProject('Job Portal');
    Object.assign(p.theme, { primary: '#1d4ed8', bg: '#f5f7fb', font: 'noto', title: 'JobPortal — Latest Government Jobs' , favicon: '💼' });
    p.auth = Object.assign(p.auth, { enabled: true, mode: 'demo', loginPage: 'pg_login', signupPage: 'pg_signup', afterLogin: 'pg_dash', afterLogout: 'pg_home' });
    const jobsApi = { id: 'api_jobs', key: 'jobs', name: 'Jobs (sample data)', kind: 'static', method: 'GET', url: '', autoLoad: true, sendToken: true, useKey: true, headers: [], body: '', staticData: JSON.stringify(JOBS, null, 2) };
    p.apis = [jobsApi];
    const jobCard = K.card([
      K.row([K.badge('{{item.category}}', 'blue'), K.badge('⏰ Last date: {{item.lastDate | date}}', 'orange')], { gap: 8, stack: false }),
      K.heading('{{item.title}}', 3),
      K.text('🏛 {{item.department}}', { fontSize: 15 }, { muted: true }),
      K.row([K.text('👥 {{item.posts | number}} posts'), K.text('🎓 {{item.qualification}}'), K.text('📍 {{item.location}}')], { gap: 18, stack: false }, { fontSize: 14 }),
      K.button('View details →', [{ type: 'go', page: 'pg_job', param: '{{item.id}}' }], { variant: 'secondary', size: 's' })
    ], { padding: 22 });
    const home = page('pg_home', 'Home', '/', [
      K.section([
        K.badge('📢 Updated daily', 'gray'),
        K.heading('Find your next government job', 1, { color: '#ffffff' }),
        K.text('Latest vacancies, eligibility, salary and last dates — all in one place.', { fontSize: 19, color: '#dbeafe' }),
        Object.assign(K.input('', 'q', 'text', { placeholder: '🔎  Search by job, department, city or qualification…', saveTo: 'search' }), { style: { width: 'full', maxWidth: 640, mb: 0 } }),
        K.row([K.text('{{api.jobs | count}} open notifications', { color: '#dbeafe', fontSize: 14 }), K.text('Free alerts · No sign-up needed to browse', { color: '#dbeafe', fontSize: 14 })], { justify: 'center', gap: 24, stack: false })
      ], { padding: 88, bg: 'linear-gradient(135deg,#1e3a8a,#1d4ed8 60%,#2563eb)', color: '#ffffff' }, { align: 'center', gap: 18 }),
      K.section([
        K.row([K.heading('Latest jobs', 2), K.text('Sorted by last date', {}, { muted: true })], { justify: 'between' }),
        K.list('api_jobs', [jobCard], { columns: 2, searchVar: 'search', sortBy: 'lastDate', sortDir: 'asc', limit: 6, emptyText: 'No jobs match “{{state.search}}”. Try another word.' }, {}, [{ type: 'go', page: 'pg_job', param: '{{item.id}}' }])
      ], { padding: 56 }),
      K.section([
        K.heading('Why job seekers use JobPortal', 2, { align: 'center' }),
        K.grid(3, ['📢|Every notification|Central and state jobs collected in one place.', '✅|Clear eligibility|Age, qualification and fee explained simply.', '⏰|Never miss a date|Last dates shown on every job.'].map(s => {
          const [i, t, d] = s.split('|');
          return K.card([K.text(i, { fontSize: 30 }), K.heading(t, 3), K.text(d, {}, { muted: true })]);
        }))
      ], { padding: 56, bg: 'var(--nb-surface)' })
    ]);
    const stat = (label, val) => K.card([K.text(label, { fontSize: 13 }, { muted: true }), K.text(val, { fontSize: 17, weight: '700' })], { padding: 16, shadow: '' }, { gap: 4 });
    const detail = page('pg_job', 'Job details', '/job/:id', [K.section([
      K.button('← Back to all jobs', [{ type: 'go', page: 'pg_home' }], { variant: 'ghost', size: 's' }),
      K.list('api_jobs', [K.card([
        K.row([K.badge('{{item.category}}', 'blue'), K.badge('⏰ Last date: {{item.lastDate | date}}', 'orange')], { gap: 8, stack: false }),
        K.heading('{{item.title}}', 1),
        K.text('🏛 {{item.department}}  ·  📍 {{item.location}}', { fontSize: 17 }, { muted: true }),
        K.grid(3, [stat('Total posts', '{{item.posts | number}}'), stat('Salary', '{{item.salary}}'), stat('Age limit', '{{item.ageLimit}}'), stat('Qualification', '{{item.qualification}}'), stat('Application fee', '{{item.fee}}'), stat('Last date', '{{item.lastDate | date}}')], { gap: 14 }),
        K.heading('About this job', 3, { mt: 10 }),
        K.text('{{item.description}}'),
        K.show(K.button('Apply now', [{ type: 'toast', text: 'Application for “{{item.title}}” submitted (demo).' }, { type: 'go', page: 'pg_dash' }], { size: 'l' }), 'loggedIn'),
        K.show(K.alert('Log in or create a free account to apply for this job.', 'info'), 'loggedOut'),
        K.show(K.button('Log in to apply', [{ type: 'go', page: 'pg_login' }], { size: 'l' }), 'loggedOut')
      ], { padding: 32 }, { gap: 14 })], { layout: 'list', where: { left: '{{item.id}}', op: 'equals', right: '{{params.id}}' }, limit: 1, more: false, emptyText: 'Sorry, this job was not found.' })
    ], { padding: 40 })], { inMenu: false });
    const dash = page('pg_dash', 'My account', '/dashboard', [K.section([
      K.heading('Welcome, {{user.name}} 👋', 1),
      K.text('This page is only visible to logged-in users. The login system, token and page protection are handled for you.', {}, { muted: true }),
      K.grid(3, [
        K.card([K.text('👤 Profile', { weight: '700' }), K.text('{{user.name}}\n{{user.email}}', {}, { muted: true })]),
        K.card([K.text('📅 Member since', { weight: '700' }), K.text('{{user.joined | date}}', {}, { muted: true })]),
        K.card([K.text('💼 Open jobs right now', { weight: '700' }), K.heading('{{api.jobs | count}}', 2, { color: 'var(--nb-primary)' })])
      ]),
      K.row([K.button('Browse jobs', [{ type: 'go', page: 'pg_home' }]), K.button('Log out', [{ type: 'logout' }], { variant: 'outline' })], { gap: 12, stack: false })
    ], { padding: 56 })], { access: 'loggedIn' });
    p.pages = [home, detail, dash].concat(authPages(p));
    p.layout.header = [K.navbar('💼 JobPortal')];
    p.layout.footer = [footer('JobPortal')];
    return p;
  }

  /* ---------- Online store (live API + real token login) ---------- */
  function store() {
    const p = baseProject('Online Store');
    Object.assign(p.theme, { primary: '#0f766e', bg: '#ffffff', surface: '#ffffff', font: 'poppins', currency: 'USD', title: 'ShopEasy', favicon: '🛍' });
    p.auth = Object.assign(p.auth, { enabled: true, mode: 'api', loginUrl: 'https://dummyjson.com/auth/login', meUrl: 'https://dummyjson.com/auth/me', refreshUrl: 'https://dummyjson.com/auth/refresh', loginPage: 'pg_login', signupPage: '', afterLogin: 'pg_account', afterLogout: 'pg_home' });
    p.apis = [
      { id: 'api_products', key: 'products', name: 'Products', kind: 'url', method: 'GET', url: 'https://dummyjson.com/products/search?q={{state.search}}&limit=24', autoLoad: true, sendToken: false, useKey: true, headers: [], body: '', testValues: { 'state.search': '' } },
      { id: 'api_product', key: 'product', name: 'One product', kind: 'url', method: 'GET', url: 'https://dummyjson.com/products/{{params.id}}', autoLoad: true, sendToken: false, useKey: true, headers: [], body: '', testValues: { 'params.id': '1' } }
    ];
    const pcard = K.card([
      K.image('{{item.thumbnail}}', { height: 190, fit: 'contain' }, { bg: '#f8fafc' }),
      K.badge('⭐ {{item.rating}}', 'gray'),
      K.heading('{{item.title}}', 4),
      K.text('{{item.price | money}}', { weight: '700', fontSize: 18, color: 'var(--nb-primary)' })
    ], { padding: 14 }, { gap: 8 });
    const home = page('pg_home', 'Shop', '/', [
      K.section([
        K.heading('Everything you need, delivered.', 1),
        K.text('Live products from a real API — search, open any product, and log in with a real token.', { fontSize: 18 }, { muted: true }),
        Object.assign(K.input('', 'q', 'text', { placeholder: '🔎  Search products (try “phone” or “watch”)', saveTo: 'search' }), { style: { width: 'full', maxWidth: 560 } })
      ], { padding: 64, bg: 'linear-gradient(180deg,#f0fdfa,#ffffff)' }, { align: 'center' }),
      K.section([
        K.row([K.heading('Products', 2), K.text('{{api.products.total}} found', {}, { muted: true })], { justify: 'between' }),
        K.list('api_products', [pcard], { columns: 4, path: 'products', limit: 12, emptyText: 'No products found for “{{state.search}}”.' }, {}, [{ type: 'go', page: 'pg_product', param: '{{item.id}}' }])
      ], { padding: 40 })
    ]);
    const product = page('pg_product', 'Product', '/product/:id', [K.section([
      K.button('← Back to shop', [{ type: 'back' }], { variant: 'ghost', size: 's' }),
      K.show(K.text('Loading product…', {}, { muted: true }), 'rule', { left: '{{api.product.title}}', op: 'isEmpty' }),
      K.row([
        K.image('{{api.product.thumbnail}}', { height: 420, fit: 'contain' }, { bg: '#f8fafc', radius: 20 }),
        K.box([
          K.badge('{{api.product.category | capitalize}}'),
          K.heading('{{api.product.title}}', 1),
          K.text('⭐ {{api.product.rating}} · {{api.product.brand}}', {}, { muted: true }),
          K.heading('{{api.product.price | money}}', 2, { color: 'var(--nb-primary)' }),
          K.text('{{api.product.description}}'),
          K.show(K.badge('Only {{api.product.stock}} left!', 'red'), 'rule', { left: '{{api.product.stock}}', op: 'less', right: '20' }),
          K.show(K.button('Add to cart', [{ type: 'toast', text: '“{{api.product.title}}” added to your cart.' }], { size: 'l' }), 'loggedIn'),
          K.show(K.button('Log in to buy', [{ type: 'go', page: 'pg_login' }], { size: 'l' }), 'loggedOut')
        ], { gap: 12 })
      ], { align: 'start', gap: 40 })
    ], { padding: 40 })], { inMenu: false });
    const account = page('pg_account', 'My account', '/account', [K.section([
      K.row([
        K.image('{{user.image}}', { height: 96, fit: 'cover' }, { radius: 999, width: '96px' }),
        K.box([K.heading('Hello, {{user.name}}!', 2), K.text('{{user.email}} · @{{user.username}}', {}, { muted: true })], { gap: 4 })
      ], { gap: 20, stack: false }),
      K.alert('You are logged in with a real token from the API. It is saved in the browser, sent with requests, refreshed when it expires, and removed when you log out.', 'success'),
      K.row([K.button('Continue shopping', [{ type: 'go', page: 'pg_home' }]), K.button('Log out', [{ type: 'logout' }], { variant: 'outline' })], { gap: 12, stack: false })
    ], { padding: 56 })], { access: 'loggedIn' });
    const lf = K.form([
      K.input('Username', 'username', 'text', { required: true, value: 'emilys' }),
      K.input('Password', 'password', 'password', { required: true, value: 'emilyspass' }),
      K.button('Log in', [], { full: true, busyText: 'Logging in…' })
    ], [{ type: 'login' }]);
    p.pages = [home, product, account].concat(authPages(p, { signup: false, loginForm: lf, loginHint: K.alert('This store uses the free test API at dummyjson.com. Its public test account is already filled in.', 'info') }));
    p.layout.header = [K.navbar('🛍 ShopEasy')];
    p.layout.footer = [footer('ShopEasy')];
    return p;
  }

  /* ---------- Business website ---------- */
  function business() {
    const p = baseProject('Business Website');
    Object.assign(p.theme, { primary: '#7c3aed', bg: '#ffffff', font: 'inter', title: 'Brightside Studio', favicon: '✨' });
    const home = page('pg_home', 'Home', '/', [
      K.section([
        K.badge('Award-winning team'),
        K.heading('We help small businesses grow online', 1),
        K.text('Websites, branding and marketing — done for you, at a fair price.', { fontSize: 19, maxWidth: 620 }, { muted: true }),
        K.row([K.button('Get a free quote', [{ type: 'go', page: 'pg_contact' }], { size: 'l' }), K.button('See our services', [{ type: 'go', page: 'pg_services' }], { size: 'l', variant: 'outline' })], { justify: 'center', gap: 12, stack: false })
      ], { padding: 104, bg: 'radial-gradient(circle at 50% 0%,#ede9fe,#ffffff 70%)' }, { align: 'center' }),
      PRESETS.find(x => x.key === 'features').make(),
      K.section([K.row([
        K.image('https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1200&q=70', { height: 360, alt: 'Our team' }, { radius: 20 }),
        K.box([K.heading('A small team that cares', 2), K.text('We have helped more than 300 local businesses build a strong online presence. We listen first, then build exactly what you need.', {}, { muted: true }), K.button('Meet the team', [{ type: 'go', page: 'pg_contact' }], { variant: 'secondary' })], { gap: 14 })
      ], { gap: 48 })]),
      PRESETS.find(x => x.key === 'cta').make()
    ]);
    const services = page('pg_services', 'Services', '/services', [K.section([
      K.heading('Our services', 1),
      K.grid(3, [['🖥', 'Websites', 'From ₹9,999'], ['🎨', 'Branding', 'From ₹4,999'], ['📈', 'Marketing', 'From ₹2,999/mo']].map(([i, t, pr]) => K.card([K.text(i, { fontSize: 32 }), K.heading(t, 3), K.text('Everything you need to look professional and win customers.', {}, { muted: true }), K.text(pr, { weight: '700', color: 'var(--nb-primary)' })])))
    ])]);
    const contact = page('pg_contact', 'Contact', '/contact', [K.section([
      K.row([
        K.box([K.heading('Let’s talk', 1), K.text('Tell us about your project. We reply within one working day.', {}, { muted: true }), K.text('📞 +91 90000 00000\n✉ hello@example.com\n📍 Your city, India')], { gap: 14 }),
        K.card([PRESETS.find(x => x.key === 'contact').make()], { padding: 28 })
      ], { align: 'start', gap: 48 })
    ])]);
    p.pages = [home, services, contact];
    p.layout.header = [K.navbar('✨ Brightside')];
    p.layout.footer = [footer('Brightside Studio')];
    return p;
  }

  function blank() {
    const p = baseProject('My Website');
    p.pages = [page('pg_home', 'Home', '/', [K.section([
      K.heading('Welcome to my website', 1),
      K.text('Click any block to change it, or drag new blocks from the left panel.', { fontSize: 18 }, { muted: true })
    ], { padding: 96 }, { align: 'center' })])];
    p.layout.header = [K.navbar('My Site')];
    return p;
  }

  const TEMPLATES = [
    { key: 'jobs', icon: '💼', name: 'Job Portal', desc: 'Job listings with search, detail pages, sign-up, login and a protected dashboard.', make: jobPortal },
    { key: 'store', icon: '🛍', name: 'Online Store', desc: 'Live products from a real API, product pages, and real token login.', make: store },
    { key: 'business', icon: '✨', name: 'Business Website', desc: 'Home, services and a contact form with validation.', make: business },
    { key: 'blank', icon: '📄', name: 'Blank', desc: 'Start from an empty page with a menu bar.', make: blank }
  ];

  window.NCLibrary = { K, PRESETS, TEMPLATES, baseProject, loginForm, signupForm, authPages, page, rid };
})();
