# Secure Student Management: Complete Beginner Guide

A source-checked, illustrated walkthrough of the actual frontend, backend, and database. Based on the repository inspected 30 Nov 2026. The live database is discussed only where explicitly verified.

# Start here: understand the whole app before reading code

This book is written for someone who is new to software development. It explains basic words before using them to describe your actual Student Management app. You can read it from the beginning, or return to a topic when you encounter it in the code. Whenever a section says a feature is *implemented*, that means we found corresponding code in this repository. It does not mean we tested a live production database. The files in this repository and the state of your running PostgreSQL server are two separate things.

## What problem does this app solve?

Imagine a university office with several paper registers. One register stores student names, another stores unpaid fees, another stores marks, and a cupboard stores course notes and hall tickets. A student or administrator has to find the right register, identify the right person, and decide who may see or change the information. Your app puts those tasks behind one web interface. It still keeps the information in separate database tables so that one fact has one clear home.

There are three broad kinds of people in the current code. A **student** views their own linked profile and other permitted records. A **staff** account has limited management access. An **admin** can manage more records, such as fees, materials, results, and hall tickets. Those are the implemented roles. A six-department-head hierarchy and an attendance module were discussed as future ideas, but we should not say they are already working in this source.

```flow
Student > own profile > own fees > released results > eligible hall ticket
Admin > student records > fees and materials > marks and sessions > publish or issue
```

The app has a web frontend, an API backend, and a PostgreSQL database. These are three different programs or systems. You can change the color of a button in the frontend without changing the database. You can change a database column without making a new input appear on screen. To create a complete feature, you often need coordinated changes in all three places.

## Frontend, backend, and database: a simple analogy

Think of a restaurant. The **frontend** is the menu and the conversation with the waiter: it shows choices and collects a request. The **backend** is the kitchen and its rules: it checks whether the order is allowed and prepares the response. The **database** is the organized store of ingredients and past orders: it keeps facts after the browser is closed. The analogy is imperfect, but it helps separate responsibilities.

In this app, the frontend is React code under `frontend/src`. The backend is NestJS code under `backend/src`. PostgreSQL contains the actual records. The browser does not directly open PostgreSQL. It sends HTTP requests to the backend. The backend checks the request and talks to PostgreSQL. That separation is why an unauthorized student cannot safely gain admin powers just by revealing a hidden button.

```flow
Browser screen > HTTP request > NestJS API > SQL query > PostgreSQL row
PostgreSQL row > API response > React state > updated screen
```

For example, the frontend fee page can show a **Create Pending Fee** form to an admin. When the admin submits it, the frontend calls an API route with a student ID, description, amount, and due date. The backend validates the request and inserts a fee row. Then the frontend loads data again and displays the new fee. If the backend is stopped, the form can still look beautiful, but no fee can be saved.

## What is a browser, a server, and a port?

A **browser** is Chrome, Edge, or another program that displays the frontend. A **server** is a program that listens for requests and sends responses. During local development, Vite serves the frontend, usually on `http://localhost:5173`, and Nest serves the API, usually on `http://localhost:3000`. `localhost` means *this computer*. The number after the colon is a **port**, like a numbered door into a running program. PostgreSQL normally listens on a different port, often `5432`.

If port 3000 is already occupied, the backend may fail to start. If the backend starts but PostgreSQL is unavailable, it may fail while connecting to the database. If both start but the frontend points to the wrong API URL, the screen may show network errors. These are different failures and need different fixes. Always read the specific error message before deleting files, changing code, or reinstalling packages.

The frontend's default API address appears in `frontend/src/services/api.js`. Backend database configuration appears in `backend/src/app.module.ts`. The backend adds `/api` to every route in `backend/src/main.ts`. Therefore the students route is reached as `/api/students`, not merely `/students` on port 3000.

## What are files, folders, packages, and commands?

A **file** holds text or data. A **folder** groups files. Source files such as `.jsx` and `.ts` tell the computer how to behave. A `.css` file describes visual styling. A `.sql` file contains database commands. A `package.json` file lists dependencies and convenient commands. `node_modules` contains installed packages; it is not the place to edit your app. A `.env` file provides local configuration, such as database connection values; secrets in it must be protected.

A terminal command runs from a working folder. `npm run dev` in `frontend` starts Vite because that folder's `package.json` defines a `dev` script. `npm run start:dev` in `backend` starts Nest in watch mode. If you run a command from the wrong folder, it may report that the script does not exist. The two `package.json` files are different because frontend and backend are separate applications.

```flow
source files > build tool > running app
package.json > npm script > command
.env values > configuration > database/API connection
```

## What is an HTTP request?

**HTTP** is the language the browser and API use to communicate. A request has a method, URL, and sometimes a body. A response has a status code and often a JSON body. In this app, `GET` asks for records, `POST` creates or performs an action, `PATCH` changes an existing record, and `DELETE` requests removal. JSON is structured text like `{ "studentId": 42, "status": "PENDING" }`. A browser can show a form, but the actual work happens only when an HTTP request succeeds.

Status codes are useful clues. `200` often means a request succeeded. `400` usually means the submitted data was invalid. `401` means authentication is missing or invalid. `403` means the account is known but lacks permission. `404` means the requested record was not found. `409` can indicate a conflict, such as trying to delete a student with fee records. `500` means an unexpected server error. Read the response message and the backend terminal output together.

The shared Axios client in `frontend/src/services/api.js` adds the stored bearer token to protected requests. That token is an access credential, not a student record. The backend verifies it and then checks role and record ownership. A logged-in student can still receive `403` for another student's data.

## What is a database table?

A table is like a spreadsheet with a fixed meaning, but a database also enforces relationships and constraints. A `students` row represents one student profile. A `fee_transactions` row represents one fee for one student. The `student_id` in the fee row points to the student's `id`. That pointer is a **foreign key**. It means the fee cannot silently belong to a nonexistent student. A **primary key** is the unique identity of a row, usually an integer `id` in this app. A student's registration number is a different identifier used for academic lookup.

Do not confuse a table definition in a `.sql` file with a table that actually exists in your live database. Running a SQL script can create or change tables; simply viewing that script in VS Code does nothing to the database. This guide explains the SQL tracked in the repository. Before claiming what the live database contains, inspect it with read-only queries or a database tool.

```flow
users.id > students.user_id
departments.id > students.department_id
students.id > fee_transactions.student_id
students.id > semester_marks.student_id
```

## A complete story: one student from sign-up to hall ticket

Suppose a learner named Anika registers with an email, password, name, department, and age. The backend creates a `users` row and a linked `students` row inside one transaction. The role is student. The student profile begins with CGPA zero and a current semester value, currently defaulting to one in the entity and related SQL. An administrator can later correct the semester or other profile information.

Anika logs in. The backend compares the submitted password with a stored password hash and sends a signed JWT. The frontend stores the token and sends it on later requests. The browser asks `/api/auth/me` on restart to restore the session. For the student register, the backend filters records by the linked account so Anika sees her own profile.

The admin creates a tuition fee. That is one `fee_transactions` row with amount, due date, and status `PENDING`. The student dashboard and fee ledger can show it. A later admin status change makes it `PAID`. This is an administrative ledger action in the current code; it is not a bank payment integration.

Anika chooses Course Notes. The frontend picks a department, semester, and subject; the backend uses her linked profile to restrict the result. A PDF download comes from a protected endpoint. The PDF bytes are on server disk and the database stores metadata and a path.

An admin enters marks for Anika's subject. New modern marks begin as draft. When an admin publishes the semester, those marks become visible in the student's lookup. If the admin corrects a score, the semester returns to draft. Some older imported results live in a separate `student_marks` table and are handled differently. This distinction matters when explaining or merging databases.

For a hall ticket, an admin creates an exam session for a department and semester, supplies or uses an exam timetable, previews a PDF, and issues it. The student's `/hallticket/mine` status checks registration number, fee conditions, previous-semester result publication, session, and issuance. The details of these gates appear later; they are not interchangeable with the file endpoint's access checks. The server generates the PDF using its own logo asset and stores the issued file path.

## How to read the rest of this book

Start with the frontend chapter to understand what a user sees and what a React component does. Then read the backend chapter to see which HTTP route receives each action and how the server enforces rules. Read the database chapter after that to understand where the data lasts. Whenever you meet a path such as `backend/src/fees/fees.service.ts`, open that file in VS Code and search for the named method. You do not need to memorize every line. Ask: **What data enters? What checks happen? What data changes? What response comes back?**

For each feature, try this four-step exercise: (1) identify the visible control, (2) find the frontend API call, (3) find the controller route and service method, and (4) identify the table or file it uses. You will begin to see the same pattern repeated. That is the fastest way to understand a full-stack app without getting lost in hundreds of files.

## Ten beginner questions answered

**Is React the database?** No. React holds temporary screen state in the browser. PostgreSQL stores records after the tab closes.

**Is a component the same as a page?** A page is often a large component, but small reusable pieces such as a theme switch or metric card are components too.

**Is a URL route the same as an API route?** No. `/students` in the browser selects a React view. `/api/students` on port 3000 is a backend HTTP endpoint.

**Does hiding an admin button secure the feature?** No. The backend must reject unauthorized requests even if somebody makes an HTTP request manually.

**Is a JWT a password?** No. It is a signed access token issued after authentication. It is still sensitive and should not be shared.

**Does adding a field to a React form add a database column?** No. The DTO, service, schema, and migration may all need coordinated changes.

**Does a SQL file change my database when I open it in VS Code?** No. A SQL editor can show text safely. The database changes only when commands are executed against it.

**Are the frontend and backend both on port 3000?** No. The frontend development server usually uses 5173, while the backend usually uses 3000.

**Is a database backup enough for uploaded PDFs?** No. Material and hall-ticket files live on disk, so back up those uploads as well.

**Can the current app assign one head to each department?** The source has department data and three roles, but no implemented per-department head permissions or workspaces. That would be a new feature.

---

# Part II - Frontend: what the user sees and what the browser does

This chapter assumes you have never built a website. The frontend is the part of the system that runs in a person's browser (or in the Android app's WebView). It draws buttons, forms, cards, tables, messages, and PDF links. The backend and database live elsewhere. A frontend can request information and display it, but it does not have the final authority to decide who may see or change a record.

## 1. Start with the basic words

**A browser** (Chrome, Edge, or a phone WebView) is a program that displays a web page. It downloads HTML, CSS, JavaScript, images, and fonts. The browser executes the JavaScript and reacts to clicks and keyboard input. **HTML** describes the meaning and structure of content: a heading is a heading, a button is a button, and an input accepts a value. **CSS** describes its visual appearance: colors, spacing, responsive layout, hover states, and animation. **JavaScript** describes behavior: when a button is clicked, collect form values, send a request, and update the screen.

This app is a **single-page application**. The browser usually loads one HTML document, then React replaces parts of the page as the user navigates. Moving from Student register to Fee ledger generally does not fetch a new HTML document. React changes the rendered view and may request fresh JSON data from the API. That is why the page can feel immediate even though the data still comes from a server.

The frontend source is mainly in `frontend/src`. The files ending in `.jsx` contain JavaScript plus **JSX**, a syntax that resembles HTML inside JavaScript. JSX describes what React should render. It does not directly insert a permanent piece of HTML at the line where you write it; React evaluates the component and updates the browser's document tree.

The complete beginner map is:

```flow
User > Browser or WebView > React components > Axios requests > Nest API
Nest API > JSON response > React state > Updated screen
```

Imagine pressing **Mark Paid**. The browser does not alter PostgreSQL by itself. The React click handler sends a `PATCH` request. The backend checks the token and permissions and changes a fee row. The response returns to the browser. React reloads or updates its data, and the button or status label changes. That entire round trip is one user action.

### What are HTTP, JSON, and an API?

**HTTP** is the request-and-response language used between the browser and the server. A request has a method and an address. `GET` asks for information, `POST` commonly creates or triggers an action, `PATCH` changes some fields, and `DELETE` removes a record. An **API endpoint** is an address such as `/api/students` where the backend accepts a particular request. **JSON** is a text format for data: `{"name":"Ananya","currentSemester":2}`. It is not a database table; it is the message format sent over HTTP.

The browser sees an API response such as `{"data":[...],"page":1,"total":250}`. React can then display the first page of a table and know how many pages exist. A `401` status means the request has no valid authentication. A `403` means the user is authenticated but lacks permission. A `404` means a requested item was not found. A failed network request may have no HTTP status at all. The interface should not show all of these as “no records.”

### What are build time and runtime?

**Source code** is what you edit in `frontend/src`. **Vite** runs a development server while you work and creates an optimized `dist` folder when you run the build command. **Build time** is when Vite prepares JavaScript for the browser. **Runtime** is when a person actually opens the app and clicks it. A Vite variable such as `VITE_API_BASE_URL` is placed in browser-facing code during the build; it is not a safe home for a database password.

The source for these basics is visible in `frontend/package.json`, `frontend/vite.config.js`, `frontend/index.html`, `frontend/src/main.jsx`, and `frontend/src/services/api.js`.

## 2. React's smallest ideas: components, props, state, and render

A **component** is a JavaScript function that returns JSX. `ThemeSwitch`, `StudentRegister`, and `ResultsPanel` are components in this app. A parent component can render a child by writing `<StudentRegister ... />`. Components let a large screen be split into meaningful pieces. A **prop** is a value passed from a parent into a child, rather like an argument passed into a function. For example, `App` passes a `role` prop to `StudentRegister`. That component uses the role to show the correct controls. The child does not own the user's role.

**State** is information a component remembers between renders. A normal local variable disappears when a function returns; a `useState` value persists as React reruns the component. A setter such as `setSearch('math')` tells React that the screen may need to be redrawn. **Rendering** means React runs the component functions and works out what the browser should display. Rendering is not the same as saving to the database. You can change local state without sending any HTTP request.

Consider a search box. The user types `Ananya`. An `onChange` handler stores that string in state. React renders the input with `value={search}`. An effect then asks the server for matching students. The new response goes into another state value. React renders new table rows. These are two state changes and one API request; the database is only read.

```jsx
const [search, setSearch] = useState('');
// search is the current value; setSearch changes it and triggers a render.
```

**A controlled input** is an input whose displayed value comes from React state. The user edits it, the `onChange` handler updates state, and React supplies the new `value`. This gives the form one clear source of truth. In this app, the login email and password, student draft, fee draft, registration profile, and result lookup number all follow this basic pattern.

A **hook** is a React helper whose name usually begins with `use`. `useState` remembers a value. `useEffect` runs work after a render, often fetching data or installing a timer. `useRef` holds a mutable value or points to a real DOM element without causing a render. `useLayoutEffect` runs a layout-sensitive effect before the browser paints, useful here for theme and focus adjustments. Do not call hooks conditionally inside a component; React relies on their order.

**An effect needs cleanup** when it starts work that can outlive its screen. This project uses `AbortController` for requests and clears intervals or event listeners. If a user searches for `A`, then quickly searches for `B`, the old `A` request should not overwrite the newer `B` result. If a component disappears, it should not leave a carousel timer running.

```flow
Input changes > State changes > React renders > Effect requests data > New state
```

Source to inspect: `frontend/src/App.jsx`, `frontend/src/StudentRegister.jsx`, `frontend/src/ResultsPanel.jsx`, and `frontend/src/LoginFeatures.jsx`.

### JavaScript notation you will meet in the code

`const` declares a binding. `const [user, setUser] = useState(null)` uses **array destructuring**: the hook returns two positions, and the code names the first `user` and second `setUser`. `null` means no user value yet. `user?.role` uses **optional chaining**: if `user` is null, it returns undefined instead of crashing. `String(user?.role || '').toUpperCase()` turns a missing role into an empty string and normalizes a present role for comparison. These are ordinary JavaScript constructs, not React-specific commands.

An **object** groups named values, such as `{ studentId: 42, amount: 900 }`. An **array** is an ordered list, such as `[studentA, studentB]`. The `map` method transforms each array item into another value; React commonly uses `students.map(student => <tr key={student.id}>...)` to turn data into table rows. The `filter` method keeps only items that match a rule. A stable `key` helps React recognize which row is which when the list changes. `...` is the spread syntax; in `{ ...user, role }` it copies fields from `user` and replaces or adds `role`.

A **callback** is a function passed somewhere so it can be called later. `onLogout={logout}` passes the logout function to the shell; it does not log out immediately. `onClick={logout}` tells a button to call it when clicked. An **event** is information about an interaction, such as typing or submitting. `event.preventDefault()` stops the browser's normal form navigation so React can handle the submit. `event.target.value` reads what a user typed into an input.

An **asynchronous** function can wait for a network result. `async` marks the function and `await api.get(...)` pauses that function's next line until the request succeeds or fails; it does not freeze the whole browser. A **Promise** represents that future result. `try/catch/finally` separates successful work, error handling, and cleanup. `AbortController` supplies a signal that cancels a request when the screen no longer needs it. These ideas appear repeatedly in App, StudentRegister, ResultsPanel, and MaterialForum.

**Conditional rendering** means choosing UI from a condition. `{isAdmin && <button>Add Fee</button>}` renders the button only when `isAdmin` is true. This is useful to avoid confusing student users with an unusable action. It is not authorization: a person can still send an HTTP request without that button. **Derived values** are calculated from existing state rather than stored independently. `const isAdmin = role === 'ADMIN'` is derived from `role`; having separate state for both could let them disagree.

**DOM** means Document Object Model, the browser's tree of page elements. React normally manages that tree. When the app calls `document.getElementById(...).focus()`, it is directly addressing a real DOM element to manage keyboard focus. A **ref** such as `useRef(null)` can also point to one. Use direct DOM operations for targeted browser behavior, while letting React own the normal content updates.

```flow
JavaScript data > Component function > JSX description > React render > Browser DOM
```

## 3. How the app first appears: `main.jsx`

The browser starts from `frontend/index.html`, which contains the root element. `frontend/src/main.jsx` calls `createRoot(...).render(...)` to place the React application there. The nested providers are not visible boxes on the screen. They supply shared capabilities. `GoogleOAuthProvider` gives Google sign-in components their public client ID. `RouterProvider` supplies the current URL and navigation tools. `React.StrictMode` enables development checks.

The code chooses `createBrowserRouter` in a normal web browser and `createHashRouter` on a Capacitor native platform. In a browser, a route may look like `/students`. A packaged mobile WebView can use a fragment such as `#/students`; this avoids expecting the local bundled-file server to understand every route. The route configuration uses `path: '*'` and renders `<App />`. That means `App.jsx`, rather than a long list of separate route declarations, chooses the visible feature page.

```flow
index.html > main.jsx > Providers > App.jsx > Visible page
```

When you ask, “Where does this page begin?”, start at `main.jsx`, then follow `App`. When you ask, “Who draws the student table?”, follow the child component rendered by `App`. The JSX tree is a map of ownership, not a list of independent web pages.

## 4. How `App.jsx` chooses a screen

`frontend/src/App.jsx` is the coordinator for navigation and shared state. It reads the current `pathname` through React Router's `useLocation` and navigates with `useNavigate`. It normalizes the path and chooses login mode or register mode when the user is signed out. When signed in, it finds a matching entry in `workspacePages`. That configuration lists Overview, Student register, Fee ledger, Semester results, Publish Result, Hallticket Forum, and Material Forum, with Course Notes and PYQ/Model Papers as Material Forum children.

`App` first decides which pages are appropriate for the role. It hides fees from staff, Publish Result from anyone except admin, and Hallticket Forum from staff. It then chooses a page component. `RegistryShell` draws the common frame. Inside it, `WorkspaceHome`, `StudentRegister`, the fee section, `ResultsPanel`, `IssueResults`, `HallticketForum`, or `MaterialForum` appears. The student home route currently redirects to Student register/My profile. This is a routing choice in the frontend. It does not create a server permission.

```flow
URL path > App's page configuration > Role filter > RegistryShell > Feature component
```

For a concrete walk-through, suppose an admin visits `/issue-results`. The `workspacePages` entry has that path. `isAdmin` is true, so the entry stays in `allowedPages`. `workspacePage.id` becomes `issue-results`. `App` renders `<IssueResults />`. Suppose a student types the same path manually. `App` redirects to `/students`; the results API independently rejects admin-only requests. That second check matters because anyone can alter a browser URL or call an endpoint directly.

`App` also sets the browser title and focuses the new page heading. This is useful for keyboard and screen-reader users: navigation changes more than the visible content. Source: `frontend/src/App.jsx`, especially `workspacePages`, `allowedPages`, `workspacePage`, and the page-rendering block.

## 5. The shared Axios client and bearer token

Source: `frontend/src/services/api.js`.

Axios is the library that sends HTTP requests. The project creates one shared instance called `api`. Its base URL is `VITE_API_BASE_URL` if configured, otherwise `http://localhost:3000/api`. A feature can write `api.get('/students')`; Axios combines the base URL and path into the full backend address. This avoids repeating the server address in every component.

A **request interceptor** runs before most requests. It reads `accessToken` from `localStorage` and attaches `Authorization: Bearer <token>`. Public `/auth/login`, `/auth/register`, and `/auth/google` requests are exempt. A **response interceptor** watches for `401` on a request that used the current token. It removes the token and dispatches a `student-session-expired` browser event. `App` listens for that event, clears signed-in state, and returns to login.

```flow
Component calls api.get > Request interceptor adds token > Backend checks token > JSON response
401 response > Clear token > App handles event > Login screen
```

`localStorage` is storage in one browser profile. It survives page refreshes but is not PostgreSQL and is not shared automatically with another device. A JWT is a signed claim about the account, not a copy of the whole student record. The backend must still check ownership of a student, fee, result, or file. A token in `localStorage` can be exposed if malicious JavaScript runs on the page, so browser security and safe dependencies still matter.

## 6. Login, registration, and Google sign-in

Sources: `frontend/src/AuthPage.jsx`, `frontend/src/App.jsx`, `frontend/src/LoginFeatures.jsx`, `frontend/src/ShiningGoogleButton.jsx`.

`AuthPage` is the visible form; `App` owns most of its form values and submission functions. `AuthPage` receives `email`, `password`, `registrationProfile`, `busy`, `error`, `message`, and callbacks as props. It owns a small local state value, `showPassword`, because only this screen needs to know whether to reveal password characters. The inputs are controlled. The page also contains a theme switch, university branding, and the Google sign-in control. `LoginFeatures` shows illustrative sample files in a carousel; those samples are presentation, not real student data.

For **email registration**, the user fills name, department, age, email, and password. `App.submit` prevents the browser's default form submission, converts age to a number, and posts to `/auth/register`. On success it returns to login with a success message and clears the password. Registration does not immediately sign the user in. The backend creates an account and student profile in a transaction; that backend process is explained later.

For **password login**, `App.submit` posts email and password to `/auth/login`. A successful response contains `accessToken` and usually `user`. `App` saves the token, sets the user, clears the password, and the signed-in workspace renders. The “Remember me” checkbox stores the email address, not the password. If a token exists when the app opens again, `App` first shows “Checking your session…” and calls `/auth/me`; it does not assume a stored token remains valid forever.

For **Google sign-in**, the Google UI returns a credential. `App.submitGoogleCredential` posts that credential to `/auth/google`; the server verifies the Google ID token and returns the app's own JWT. The browser then stores that app token in the same way as password login. A new Google account may exist without a linked student profile: Google identity and academic student data are separate concepts. The frontend cannot safely decide by itself that a Google identity owns a particular student record.

```flow
Registration form > POST /auth/register > Success message > Login form
Password form > POST /auth/login > App JWT > Workspace
Google control > Google credential > POST /auth/google > App JWT
```

The `busy` state locks or disables repeat submission while a request is in progress. The `error` state shows failures in an alert region, and `message` shows success in a status region. That separation helps the user tell “the server rejected this” from “the screen is still waiting.”

## 7. Session restore, expiry, and logout

Source: `frontend/src/App.jsx` and `frontend/src/services/api.js`.

A **session** here is the period during which the app considers a user signed in. The token is persisted in browser storage; React's `user` state is reconstructed after a fresh page load. On startup, `checkingSession` is true if a token is stored. `loadMe` calls `/auth/me`. If it succeeds, `App` stores the returned user object. If it fails, `App` removes the token and returns to login. `AbortController` prevents a late result from changing state after the component has stopped waiting.

On expiry, the Axios interceptor emits an event. `App` handles it by clearing user, student, and fee state, showing a message, and navigating to `/`. Logout also removes the token and resets form and list state. It is important that logout clears what the previous user saw; otherwise a second person using the same open browser might momentarily see stale data. Remembered email may remain according to the checkbox setting. It is only an input convenience.

```flow
Open app > Stored token? > GET /auth/me > Valid user / Login
Logout click > Remove token > Clear React state > Login
```

Common confusion: “The page remembers my email, so am I logged in?” No. Remembered email and an authenticated token are different values. Another confusion: “I can hide the admin button, so students cannot perform the action.” No. Hiding a button changes the visible interface. The server must check the JWT, role, and record scope.

## 8. `RegistryShell`: the common workspace frame

Source: `frontend/src/RegistryShell.jsx` and `frontend/src/registry.css`.

A **shell** is the repeated outer layout around pages. In this app it contains the university logo and name, the navigation rail, the current workspace breadcrumb, today's date, the account identity, the theme switch, and the logout button. Its `children` prop is the actual current feature page. Using a shell means every feature does not have to implement its own sidebar and account controls. If you change the shell, many pages change together.

`RegistryShell` receives `pages` from `App`, rather than inventing permissions itself. The `activePage` prop determines which link gets `aria-current="page"`. That attribute tells assistive technology which page is active. A student sees the Student register link labeled “My profile,” because the same underlying feature has a different user purpose. The shell shows `role` and display name, but those labels do not authorize server requests.

The Material Forum navigation is a group. The shell tracks an `expanded` set. Clicking the group toggle expands or collapses its children. On small screens it expands groups automatically so the horizontal mobile navigation and accessibility state agree. `aria-expanded` announces the toggle state; hidden children get `aria-hidden` and a negative tab index. This detail prevents keyboard focus from landing on an invisible link.

```flow
App passes pages > RegistryShell draws navigation > Child page fills main area
```

## 9. Theme and visual components

Sources: `frontend/src/ThemeSwitch.jsx`, `frontend/src/App.jsx`, `frontend/src/AuthPage.jsx`, `frontend/src/index.css`, `frontend/src/registry.css`, `frontend/src/dashboard.css`, `frontend/src/results.css`, and `frontend/src/forum.css`.

The **theme** is the choice between light and dark appearance. `App` holds `isDark`. `ThemeSwitch` receives `isDark` and `onToggle` as props, so the same switch can appear on the login page and in the workspace. It is rendered as a checkbox with `role="switch"` and an accessible label. Its decorative track is marked `aria-hidden`, because the real input already conveys its meaning. `App` sets `document.documentElement.dataset.theme` and updates the browser theme-color meta tag. It also tries to save the preference in `localStorage`. If storage fails, the current page can still use its in-memory choice.

The project mixes utility classes with dedicated CSS files. A **utility class** expresses one small rule in the JSX, such as padding or flex alignment. Component CSS holds longer styling systems: the dashboard's cards, forum layout, login decoration, and responsive behavior. A component such as `ShiningGoogleButton` or `InteractiveCTAButton` wraps repeated visual behavior. These are pieces of the interface, not independent data features.

The frontend image files are under `frontend/public`. Public files can be referenced by path from the built app. The hall-ticket PDF logo is separately bundled in the backend; changing only the frontend logo cannot change an already generated PDF. Always trace where an image is loaded before assuming one asset controls every place it appears.

## 10. The Overview and student dashboard

Sources: `frontend/src/WorkspaceHome.jsx`, `frontend/src/StudentDashboard.jsx`, `frontend/src/dashboardParts.jsx`, and `backend/src/dashboard/dashboard.controller.ts`.

A **dashboard** compresses many records into a few useful summaries. It should answer, “What needs attention?” and offer a path to the detailed page. The admin and staff Overview uses `/dashboard/summary`. The student's dashboard is embedded in the Student register/My profile screen through `StudentRegister`, not on the `/home` route; it uses `/dashboard/me` and checks `/hallticket/mine`. The server calculates totals from the database; the frontend formats them as cards, lists, and calls to action. For example, an admin may see pending fees, overdue amounts, results awaiting publication, or sessions lacking tickets. A student may see their profile, next fee due, available materials, released semesters, and hall-ticket state.

`dashboardParts.jsx` defines repeated presentation pieces such as `Metric`, `DashSection`, and `Attention`. `Metric` can show a label, value, detail, and optional link. It can show a loading skeleton before data arrives. Currency is formatted for India with `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })`. This is display formatting; it does not change the numeric database value. The UI can show `₹25,000` even though JSON carries a number such as `25000`.

```flow
Dashboard component > GET /dashboard/summary or /dashboard/me > JSON totals > Cards and links
```

The dashboard is a good example of **derived information**. A pending fee count is calculated from fee rows. It should not be treated as a separate permanent field on the student unless the design specifically requires a snapshot. A fresh GET can change the count after an admin marks a fee paid.

## 11. Student register: browse, search, edit

Source: `frontend/src/StudentRegister.jsx` and `frontend/src/student-register.css`.

This screen serves different people. An admin can manage records. Staff have narrower edit ability. A student should see only their linked profile. `App` passes the role and a callback to announce that records changed. `StudentRegister` tracks the search text, current page, API result, editor draft, busy state, and messages. The **draft** is the unfinished form data. It should not alter a database row merely because someone typed into a field.

The list is server paginated. Imagine 5,000 students. Downloading all 5,000 every time would slow the screen and use unnecessary data. Instead, the component requests a page with search and limit parameters. The response provides the rows, total count, and total pages. Clicking Next changes page state, which triggers a new request. Changing the search should reset the page, because page 7 of the old query may not exist in the new result.

An admin's **Add student** action opens an editor. The form gathers identity and academic fields, then sends `POST /students`. Editing an existing row sends `PATCH /students/:id`. The backend validates values and permissions. The frontend may display fields such as `currentSemester`, but the backend is still responsible for checking its legal range and any rule about who may edit it. After a successful save, the component increments its `revision` state; the data-loading effect reruns. It also calls `onRecordsChanged`, allowing `App` to refresh related information elsewhere.

```flow
Search + page > GET /students > Table rows > Open editor > POST or PATCH > Reload
```

**Student ID versus registration number:** a database row has an internal numeric `id`. A university registration number is a separate academic identifier stored as `registrationNumber`. The fee form may target `studentId`, while results lookup asks for `registrationNumber`. Treating them as interchangeable can attach a record to the wrong person.

**Semester:** `currentSemester` is the student's current term, typically 1 through 8. It is not the same as the semester of one historical result. Updating it affects what materials a student can see and which current hall-ticket session the backend seeks. It does not automatically create marks, fees, or tickets.

## 12. Why there is a separate fee-student combobox

Source: `frontend/src/FeeStudentCombobox.jsx` and `frontend/src/App.jsx`.

When an admin adds a fee, the form needs to identify the student. `FeeStudentCombobox` is a searchable picker. It displays a student name and internal ID, filters available students as the admin types, and supports Arrow Up, Arrow Down, Enter, and Escape. It uses accessibility roles `combobox`, `listbox`, and `option` so assistive technology can describe the control.

`App` loads the picker choices separately from the fee ledger. It fetches student pages with a limit of 100 until it has all available rows, deduplicates IDs, and records loading or error state. Why is that separate? The ledger's current page might display only 12 fee rows, and the main student list might show only the first 100 students. Neither is a complete set of student choices for creating a fee. A student missing from the picker could cause an admin to think they do not exist. The picker has a Retry action if loading fails.

The combobox calls `onChange(String(student.id))`; the fee form later converts that ID to a number for the API. Selecting a name alone is not sufficient because two people can have the same name. The internal ID uniquely targets the record.

## 13. Fee ledger: records, status, filters, and pages

Source: `frontend/src/App.jsx`, fee section and helpers near the top of the file.

A **fee transaction** is one row: a student, description, amount, due date, and status. The UI calls this a ledger because a student can have multiple obligations over time. The page holds `feePage`, `feePageSize`, `feeSearch`, `feeStatusFilter`, `feeTotal`, and `feeTotalPages`. An admin can filter and page through the table. The student view accumulates all of that student's pages, so its summary can be complete instead of stopping at the first page. The server still limits each individual page to 100 rows.

`App` shows the Add Fee button only for admins. The form has a student picker, fee type, department, number of papers for exam fee, amount, and due date. The current UI calculates a tuition amount from a department rate map: CSE 85,000; IT 60,000; CIVIL 55,000; EEE, ECE, and MECH 50,000. The exam fee is `225 × numberOfPapers`. These numbers are current frontend rules, not a general university policy. For example, four exam papers produce `4 × 225 = 900`. If the policy changes, the code and tests must change deliberately.

The form rejects missing fields, an invalid paper count, and a due date before the current campus date. It sends a body like this:

```json
{"studentId": 42, "description": "Exam Fee", "amount": 900, "dueDate": "2026-12-20"}
```

The server creates a **PENDING** fee. It does not charge a card or transfer money. Later an admin can change the status through `PATCH /fees/:id/status` with `{"status":"PAID"}`. The UI reloads after the write. A student can inspect their own status but cannot use the admin status action. Source for the related API: `backend/src/fees/fees.controller.ts` and `backend/src/fees/fees.service.ts`.

```flow
Admin selects student > UI calculates amount > POST /fees > PENDING row > Student sees due
Admin marks paid > PATCH /fees/:id/status > PAID row > Dashboard updates
```

Common confusion: “Is the amount in the UI the final security check?” No. A caller could bypass the UI and send a request directly. Backend DTO validation, role checks, and business rules matter. Also, a fee status of PAID is an administrative record. It is not proof that an online payment gateway completed a transaction.

## 14. Result lookup and the student marksheet

Sources: `frontend/src/ResultsPanel.jsx`, `frontend/src/resultGrades.js`, and `frontend/src/results.css`.

The result screen begins with a **registration-number lookup**. The user enters a number, and the component sends `POST /results/lookup`. Why POST when this is a read? The endpoint accepts the lookup number in a request body, and the backend applies ownership and no-store behavior. It returns a student plus matching marks. The frontend then reveals a marksheet, with semester selection, subject rows, marks, total, grade, and supporting messages.

`ResultsPanel` manages `number`, `checking`, `error`, `record`, and whether details are revealed. It also holds refs for the request controller and focus handling. If a second lookup begins while the first is still running, the previous one can be aborted. If a marksheet closes, focus should return to the input or previous control. These details make a search screen predictable under slow networks and keyboard use.

The backend may combine modern `semester_marks` with older imported `student_marks`. A modern row's `published` flag decides whether a student can see it. A student cannot view another student's result merely by guessing their registration number: the backend adds a condition tying the student record to the signed-in user. Admin and staff lookup permissions differ, but mark entry and publishing are admin actions. Do not confuse **being able to look up** with **being able to edit or release**.

The frontend's `resultGrades.js` defines display bands such as `O` at 90 or above, `A+` at 80 or above, and `Fail` below 40, along with separate conduct labels. The backend has its own grade calculation. This is a place to verify both sides if grade rules change; otherwise one view could disagree with the API.

```flow
Registration input > POST /results/lookup > Ownership check > Released rows > Marksheet
```

## 15. IssueResults: mark entry and publication

Source: `frontend/src/IssueResults.jsx`, with API behavior in `backend/src/results/results.controller.ts` and `backend/src/results/results.service.ts`.

`IssueResults` is an administrator workspace. It helps the admin find a student, inspect a semester, enter marks, and publish that student's result. It loads student pages, result statuses, subject lists, imported internal marks, and modern mark rows as needed. A subject has an internal and external part; the backend currently caps a saved internal mark at 40 and external at 80. The score calculation uses internal plus 75% of external, producing a 100-point total. For example, internal 30 and external 80 yields `30 + 80 × 0.75 = 90`.

The important workflow is **draft → review → publish**. Saving a mark writes or updates a row but leaves the semester unpublished. If a previously published mark is corrected, the backend returns the semester to draft before saving. An admin then reviews and publishes the semester. Students should not see a half-corrected result. Publication records a timestamp and updates CGPA using published modern marks. This is why the UI separates Save from Publish Result.

```flow
Admin finds student > Select semester > Enter marks > Save draft > Publish semester
Correct published mark > Semester returns to draft > Review > Publish again
```

An **imported internal mark** is historical data from the imported marksheet model. It can help the admin understand prior values, but it is not automatically the same row as a new `semester_marks` entry. The UI communicates with several endpoints, such as `/results/statuses`, `/results/subjects`, `/results/imported-internal`, `/results/marks`, and `/results/publish`. Read the actual service when interpreting whether a value is a draft, a published modern result, or imported history.

## 16. Material Forum: department, semester, subject

Source: `frontend/src/MaterialForum.jsx` and `frontend/src/forum.css`.

The Material Forum is a content library for academic PDFs. Its selector is hierarchical: choose a department, then semester, then subject, then see that subject's materials. This prevents one giant mixed list of files. For an admin or staff member, the screen can select a department and semester. For a student, the screen derives the department from the signed-in student's profile and restricts semester choices to `1 ... currentSemester`. Those constraints are also enforced by `MaterialsService` on the backend. An altered browser request must not reveal another department's files.

The component keeps several kinds of state. `departments` is the list of choices. `department` and `semester` are the current filters. `subjects` depends on those filters; `subjectId` is the chosen subject. `materials` depends on the subject. `subjectsStatus` and `materialsStatus` indicate whether each request is idle, loading, ready, or failed. A change high in the chain invalidates data lower in it. For instance, changing department must clear the previously selected IT subject because it may not exist in the new department.

```flow
Student profile > Allowed semesters > Subject list > PDF metadata > Protected file
Admin department choice > Semester choice > Subject list > Upload form
```

The backend table uses `materialType` values `note`, `pyq`, and `model`. The UI splits the returned rows into `notes` and `papers` arrays. There are two visible tabs: Course Notes and PYQ & Model Papers. The tabs share the same subject context and data source. The table row stores title, type, original filename, and a file path on the server. The browser initially receives metadata, not every PDF's bytes. Only when the user chooses Read or Download does it fetch a particular file.

### Course Notes

The Course Notes tab lists PDF notes for one subject. A student can open or download a note. An admin can add one with title and PDF, edit its metadata or file, or remove it. The form builds a `FormData` object because an ordinary JSON object cannot carry a file as a multipart upload. The request goes to `POST /materials` for a new row or `PATCH /materials/:id` for an edit. When it succeeds, the component increases a refresh value so the list is requested again. That is a deliberate reload of authoritative data, rather than assuming the form draft is identical to what the server stored.

### Previous-year questions and model papers

The other tab shows `pyq` and `model` rows. A `paperLabel` can distinguish a year or session from the title, such as “Nov 2025.” A model paper and a previous-year question paper may share a subject, but they are not the same type. The picker and list labels make that difference visible. The server validates the type so a caller cannot invent an arbitrary category by changing the request body.

### Read versus Download

The code asks the protected endpoint for a blob and creates a temporary browser object URL. A **blob** is a chunk of binary data in browser memory; here it contains PDF bytes. “Read” can open that URL in a viewer. “Download” can attach it to a temporary link and save it. This is different from putting a public `/uploads/...` link in the page. The API can check the signed-in user's department, semester, and role before returning bytes. The temporary URL should be revoked after use so the browser can release memory.

## 17. Hallticket Forum: two user journeys

Source: `frontend/src/HallticketForum.jsx`, `backend/src/hallticket/hallticket.controller.ts`, and `backend/src/hallticket/hallticket.service.ts`.

The Hallticket Forum shows different work according to the role. **Admin** prepares exam sessions, selects students, handles templates, previews a ticket, and issues it. **Student** checks their ticket status and downloads their own issued PDF when the backend allows it. The interface is not the main security check; the controller and service enforce admin-only setup and ownership of a downloaded file.

An exam **session** is a named run for a department and semester. It is not the same as an individual exam date. The server's hall-ticket service reads timetable rows for scheduled subject date, time, and venue. The admin selects a student belonging to that department. A **preview** renders a PDF to inspect the layout and source data. **Issue** renders and stores a PDF file, then creates or updates a `hall_tickets` row. A preview does not create the issued record. If an admin issues again for the same student and session, the server updates the existing ticket reference.

```flow
Admin creates session > Chooses student > Preview PDF > Issue PDF > Ticket row
Student opens forum > Eligibility checks > Issued status > Download own PDF
```

The student status can report missing registration number, pending tuition, pending exam fee, prior result not published, no matching session, not issued, or issued. The backend applies those checks in order. The current fee gates search pending fee descriptions for keywords; if no matching fee row exists, the gate treats that category as clear. That is an implementation detail worth discussing with the university before claiming it represents a complete financial policy. A student in semester 2 or later also needs a published prior-semester result under the current rule. Semester 1 has no previous result to check.

The PDF includes server-side assets and timetable data. The frontend does not draw the final hall-ticket PDF itself. The hall-ticket PDF renderer has its own logo image in `backend/src/hallticket/assets`. A visual change to the React header cannot retroactively alter issued PDF files. To test branding, actually preview and inspect a newly generated PDF.

## 18. UI states are part of correctness

Sources: `frontend/src/App.jsx`, `frontend/src/StudentRegister.jsx`, `frontend/src/MaterialForum.jsx`, `frontend/src/ResultsPanel.jsx`, and `frontend/src/WorkspaceHome.jsx`.

A backend can be perfectly correct while a screen still confuses people. For any data-loading feature, distinguish at least these states: **idle** (not requested yet), **loading** (a request is in progress), **ready with data**, **ready with no data**, and **error** (the request failed). If the screen treats an error as an empty list, a user may believe records disappeared. If it shows old rows while changing filters without an indication, the rows may look as if they belong to the new filter.

The project has explicit status flags in several features. `MaterialForum` tracks separate subjects and materials status because one request can succeed while the other fails. `App` tracks student and fee status, plus `busy` while submitting. `ResultsPanel` tracks whether it is checking a registration number. Dashboard metric components can show skeletons while waiting. Feedback is surfaced through status and alert regions so a user knows whether an action succeeded.

An **optimistic update** would immediately change the screen before the server confirms a write. Much of this app instead reloads after a successful response, using a revision or refresh counter. That is simpler to reason about when fees and marks require server validation. A request may fail because the record was changed, the token expired, or validation rejected it; then the UI should show the error and leave the user's input understandable.

```flow
Action > Busy state > API response > Success message + reload / Error message
```

## 19. Accessibility: make the screen understandable without a mouse

Sources: `frontend/src/AuthPage.jsx`, `frontend/src/RegistryShell.jsx`, `frontend/src/FeeStudentCombobox.jsx`, `frontend/src/App.jsx`, and `frontend/src/LoginFeatures.jsx`.

**Accessibility** means the interface can be perceived and operated by people with different abilities and tools. It is also helpful to everyone: a labeled form is easier to understand, and keyboard navigation is useful on a laptop. In this repo, labels identify inputs; buttons have meaningful text or `aria-label`; page navigation uses `aria-current`; status and error messages use `role="status"` and `role="alert"`; new page headings can receive focus; the student picker supports arrow keys; and the login carousel respects a reduced-motion preference.

Why does focus matter? A sighted mouse user can see that the page changed. A screen-reader user may still be positioned on the old sidebar link after navigation. Moving focus to the new heading announces the new context. Why does `aria-expanded` matter? It tells assistive technology whether a group is open, rather than requiring it to guess from CSS. Why does an image sometimes have `alt=""`? If the adjacent text already says “XYZ University,” repeating it as the logo's alternative text can be noise. A meaningful stand-alone image should instead have useful alternative text.

Do not confuse accessibility attributes with permissions. `aria-hidden` hides content from assistive technology; it does not secure an API endpoint. A hidden admin control can still be called by a malicious client. Use the same UI care and server security independently.

## 20. Browser versus Android app

Sources: `frontend/src/main.jsx`, `frontend/capacitor.config.json`, and `frontend/ANDROID.md`.

**Capacitor** wraps the built React app in a native shell. On Android, a WebView displays the same React interface. This gives the project one primary frontend codebase. The Android project under `frontend/android` contains native build files and resources, but it is not a second implementation of StudentRegister or MaterialForum. To update Android's web content, build the frontend and sync it into the native project. `capacitor.config.json` names the app and points `webDir` at `dist`.

The phone's `localhost` is the phone, not your laptop. During development, a physical device needs an API URL reachable over the network; a production build needs a suitable HTTPS API endpoint. CORS and mobile origins are configured in the Nest bootstrap. The router uses a hash route on native platforms so bundled local content can navigate within the app. Test both browser and mobile layouts, because a screen that fits a desktop table may still overflow a narrow phone.

```flow
React source > Vite build to dist > Capacitor sync > Android WebView
Android WebView > Reachable API URL > Nest backend > PostgreSQL
```

## 21. How to read a component file without getting lost

Start with the **import lines**. They tell you which other components, hooks, and services the file uses. Then find the exported function, such as `export default function StudentRegister(...)`. Read its props: what information comes from the parent? Find `useState` calls: what local information can change? Find `useEffect` calls: what data is fetched or what listeners are installed? Find functions that call `api.get`, `api.post`, `api.patch`, or `api.delete`: these are the points where the browser talks to the backend. Finally read the returned JSX: which button calls which function, and which state determines visibility?

Try this with `MaterialForum.jsx`. Begin with the props `isAdmin`, `isStudent`, `students`, and active tab. Find state for department, semester, subjects, subject ID, and materials. Follow the effects: a selected department and semester lead to a subject request; a selected subject leads to a material request. Then follow the upload form's submit handler to `/materials`. Read the API endpoint implementation in `backend/src/materials` afterward. This gives you a complete path from visible control to database operation.

```flow
Imports > Props > State > Effects + handlers > JSX > API controller
```

## 22. A complete click trace: add a student

An admin opens Student register. `App` has already chosen the page from the URL and role. `StudentRegister` shows an Add action. The admin opens the editor and types a name, email, age, department, CGPA, and possibly current semester. The draft state changes as the user types. On submit, the component sends a `POST /students` request through the shared Axios instance. Axios adds the Bearer token. The backend JWT and role guards confirm admin access; its DTO validates field types and limits. `StudentsService` resolves the department, creates the profile, and may link an existing unlinked user account by matching email. The API returns a public student representation. The frontend shows success, reloads the table, and informs `App` that related data changed.

If the email already exists as a student record, the database unique rule and backend handling reject the duplicate. If the token expired, Axios clears it and `App` returns to sign-in. If the network failed, the editor should remain understandable and display an error. Notice how each layer has its own job: browser collects, Axios transports, controller validates and authorizes, service applies the rule, PostgreSQL stores, and React shows the result.

```flow
Admin form > React draft > Axios POST > Nest guards + DTO > StudentsService
StudentsService > PostgreSQL > JSON response > React reload > New table row
```

## 23. A complete click trace: student reads a course note

A student signs in and opens Material Forum. The frontend already knows the signed-in user's role and has loaded a profile, but it still asks the API for allowed subjects. The student's department and `currentSemester` determine which subjects the server returns. The student selects a subject, and `MaterialForum` asks `/materials?subjectId=...` for metadata. The note row shows its title. The student clicks Read. The browser sends an authenticated request for `/materials/:id/file`; the server verifies that the subject belongs to the student's permitted department and semester before returning PDF bytes. The frontend makes a temporary object URL from the blob and opens it.

This flow shows why a PDF is not simply a public file path in the database. The database row provides metadata and the server-side path; the service checks authorization and streams bytes. If the student edits a URL to request a future-semester note, the backend's access check should reject it. If the file path in the database points to a missing disk file, the metadata may still display but the Read action can fail. Backups and deployments must keep database rows and uploaded files together.

## 24. Common beginner questions about this frontend

**“Where are my students stored?”** Not in a JSX file. The JSX renders values returned from the API. PostgreSQL stores the records. React state holds a temporary copy while the screen is open.

**“What does a component do?”** It is a reusable function for a visible piece of UI or a feature screen. Components can contain state and event handlers. A component does not need its own database table.

**“What is a prop?”** It is input passed from a parent component. `App` passes `role` to `StudentRegister`; `StudentRegister` should use that information for display, while the backend checks the real role from the token.

**“What is a hook?”** It is a React API such as `useState`, `useEffect`, or `useRef`. Hooks help a function component remember values and synchronize with browser or network events.

**“What is an effect?”** Work React runs after rendering in response to dependencies. It is often where a screen fetches data. Effects should clean up requests, listeners, and timers when appropriate.

**“Why is a form draft different from a database row?”** The draft changes with each keystroke. The row changes only after a successful API request. Canceling a form should discard the draft.

**“Why does refresh use a number?”** Incrementing `refresh` or `revision` changes a dependency of a data-loading effect. The effect then reloads from the server. The number is a signal, not a record count.

**“What is a role?”** An account category such as admin, staff, or student. The frontend uses it to present suitable pages, and the backend must enforce it for requests.

**“Why does one screen call many endpoints?”** A complex page may need a student list, subjects, statuses, and marks. Those are different resources. Keeping API operations separate allows each service to validate its own data.

**“What is not yet built?”** The inspected frontend has no attendance feature and no separate workspaces for six department heads or a head master. Department choice exists as data and filter context, not a department-head permission model. Discuss those as future design work, not current functionality.

## 25. A practical reading and testing route

First, run the frontend's static checks and tests when dependencies are installed: `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` from `frontend`. These check different things. Lint finds suspicious patterns. Typecheck checks configured types but does not magically make every JSX value strongly typed. Tests simulate component behavior. Build verifies that Vite can package the source. None of them alone prove a live PostgreSQL-backed end-to-end journey works.

Second, open the app in the browser and follow a single story. Sign in as admin. Add one student. Create one fee. Save marks, then publish them. Create materials and a hall-ticket session if the database and uploads are configured. Sign out and sign in as that student. Check that the student sees only their own profile, fees, released result, permitted materials, and issued hall ticket. Pay attention to the exact status messages at every step. Repeat with a staff account to see the narrower navigation.

Third, if something fails, locate the layer. If the button is absent, inspect role and rendering logic in React. If the button appears but nothing happens, inspect the event handler and browser console. If a request fails with 401 or 403, inspect authentication, role, and ownership checks. If the request reaches the server but errors on a table, inspect migrations and PostgreSQL. If a PDF row appears but its file fails to open, inspect disk uploads and file paths. A good developer traces the request rather than guessing from the visible symptom.

```flow
Visible symptom > Browser event + network request > Controller + service > Database / file
```

The frontend is a presentation and interaction layer with real responsibilities: it collects inputs clearly, sends the intended request, shows loading and failure honestly, and makes navigation accessible. The backend chapter explains the authority behind those screens; the database chapter explains where durable records and relationships live.

---

# Part III - The backend, explained from zero

This chapter teaches the server side of the current repository. You do not need to know NestJS before reading it. Every important term is introduced before the code that uses it. A path such as `backend/src/auth/auth.service.ts` tells you where to open the actual implementation. The examples use fictional students and amounts; they are explanations, not claims about rows in your live database.

## 1. What happens when a browser talks to a server?

Imagine a student opens the fee page. The browser cannot simply read the PostgreSQL database. The browser sends an HTTP request to the backend. The backend checks who the student is, asks the database for only that student's fees, and sends a JSON response. The browser turns the JSON into a table. The backend is the gatekeeper and the database is the durable storage.

```flow
Student clicks Fees > Browser sends GET /api/fees > Nest controller checks token > FeesService queries PostgreSQL > JSON comes back
```

**HTTP** is a request-and-response protocol. A request has a method, URL, headers, and sometimes a body. A response has a status code, headers, and usually a body. A `GET` normally reads; `POST` creates or performs an action; `PATCH` changes part of a record; `DELETE` removes one. For example, `GET /api/students?page=2&limit=8` has query parameters after `?`. `PATCH /api/students/15` has an ID in the URL path and typically a JSON body with fields to change. The server returns JSON such as `{ "data": [...], "page": 2, "total": 73 }`.

A URL like `http://localhost:3000/api/fees` has several pieces: `http` is the scheme; `localhost` means this computer; `3000` is the listening port; `/api` is the prefix configured in `backend/src/main.ts`; and `/fees` identifies the feature controller. In a deployed system, `localhost` must be replaced by a server address reachable from the user's device. If port 3000 is occupied by another process, this backend cannot bind to it.

**Status codes** tell the caller the kind of outcome. A successful read is usually 200. A successful creation is usually 201 in Nest unless overridden. Invalid data is 400. Missing or invalid authentication is 401. Authenticated but forbidden is 403. An unknown record is 404. A uniqueness or business-rule collision can be 409. A browser can receive a useful error response even while its page continues to display. The frontend must handle both the success and error paths.

**JSON** is a text format for values, objects, and arrays. It does not carry JavaScript methods, database connections, or a TypeScript class instance into the browser. An API response `{ "studentId": 15, "status": "PENDING" }` is just data. This distinction matters because a returned record does not automatically update every component in the browser; the frontend must store the response or reload relevant data.

## 2. The backend's folder pattern: module, controller, service, DTO

Source: `backend/src/app.module.ts`, `backend/src/students/students.module.ts`, `backend/src/students/students.controller.ts`, `backend/src/students/students.service.ts`, `backend/src/students/dto/create-student.dto.ts`.

NestJS organizes code into features. A **module** declares which controllers, services, and other modules a feature uses. A **controller** receives HTTP calls. A **service** contains the work and business rules. A **DTO** (Data Transfer Object) describes acceptable input. An **entity** maps some TypeScript objects to database tables. A **guard** decides whether a request may continue. A **decorator** is an annotation beginning with `@`; Nest reads it to register routes, validation, or access rules.

```flow
POST /api/students > StudentsController.create > CreateStudentDto validation > StudentsService.create > students table
```

For a new student, the controller's `@Post()` method accepts a `CreateStudentDto` body. The global validation pipe checks that email is an email, age is an integer in range, and so on. `@Roles(UserRole.ADMIN)` says this route is for admins. The service looks for an existing account, finds or creates a department, saves the student, and returns a safe public view. The response is not the whole entity: `publicStudent()` deliberately returns the fields that the UI needs. You can understand a feature by reading those layers in order: route, DTO, service, table.

The **dependency injection** pattern means Nest constructs a service and passes its dependencies to its constructor. In `StudentsService`, `@InjectRepository(Student)` supplies the Student repository and `DataSource` supplies a transaction and direct query access. This is easier to test than having every method open its own database connection.

The backend uses two database styles. **TypeORM repositories** are used heavily for `users`, `students`, `departments`, and `fee_transactions`. A repository offers operations such as `findOne`, `save`, and a query builder. Some newer features, including results, materials, hall tickets, and dashboard summaries, call `DataSource.query` with SQL directly. Both approaches reach the same PostgreSQL database. A beginner should first ask, “Which table is queried?” rather than worrying about which style is superior.

## 3. Starting the API: configuration, CORS, and validation

Source: `backend/src/main.ts`, `backend/src/app.module.ts`, `backend/src/auth/auth.module.ts`.

The program starts at `main.ts`. `NestFactory.create(AppModule)` builds the application from the registered modules. `app.setGlobalPrefix('api')` changes a controller route `/students` into `/api/students`. The app enables CORS, installs a global `ValidationPipe`, then listens on `PORT` or 3000. `AppModule` loads `.env` and connects TypeORM to PostgreSQL using `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, and `DB_DATABASE`.

```flow
npm run start:dev > main.ts > AppModule > PostgreSQL connection > HTTP listener on 3000
```

The options `whitelist: true` and `forbidNonWhitelisted: true` are important. A request containing an extra field that a DTO does not permit is rejected instead of silently accepting it. `transform: true` lets the pipe transform values when DTO metadata requests it. This gives predictable input shapes. It does not replace business checks in services: a `studentId` can be a valid positive integer and still point to a nonexistent student.

**CORS** is a browser rule about which website origin may read responses from the API. This app accepts configured `FRONTEND_ORIGIN`, localhost development origins, and Capacitor origins. CORS is not user authentication: a command-line HTTP client can call the API independently of CORS, so protected routes still need JWT and ownership checks.

`synchronize: false` in `app.module.ts` is a safety decision. TypeORM will not automatically create or alter tables to match entity classes. That means the SQL schema must already be present. If a developer adds a column in TypeScript but never applies matching SQL to PostgreSQL, the API may compile but fail at runtime with a “column does not exist” error. A missing `.env`, unreachable PostgreSQL, or absent `ADMIN_EMAIL` and `ADMIN_PASSWORD` can prevent startup before any page can log in.

## 4. Authentication versus authorization

Source: `backend/src/auth/auth.service.ts`, `backend/src/auth/jwt.strategy.ts`, `backend/src/common/guards/jwt-auth.guard.ts`, `backend/src/common/guards/roles.guard.ts`.

**Authentication** asks, “Who are you?” **Authorization** asks, “Are you allowed to do this?” Password login and Google sign-in authenticate. JWT verification identifies the caller on later requests. `RolesGuard` authorizes a category of users, such as admins. A service-level owner check authorizes access to a particular record. All three layers matter.

```flow
Login > signed JWT > Bearer header > JwtAuthGuard > RolesGuard > service owner check
```

`JwtStrategy` extracts the token from the `Authorization: Bearer ...` header and verifies it using `JWT_SECRET`. Its `ignoreExpiration: false` means an expired token fails. The token payload has `sub` (user ID), email, and role; the strategy turns these into `request.user`. The default signing lifetime in `AuthModule` is 15 minutes unless `JWT_EXPIRES_IN` is set. A token is **signed**, so the server can detect tampering. It is not encrypted: do not put a password or private record in it.

`RolesGuard` reads metadata set by `@Roles(...)`. If a route specifies admin, the guard rejects a student with 403. If a route does not specify roles, the guard allows any role that already passed the JWT guard. This is why a controller's class-level `@UseGuards(JwtAuthGuard, RolesGuard)` and each method's `@Roles` must be read together. For example, `GET /api/results/subjects` is authenticated but has no explicit role restriction, while `POST /api/results/publish` is admin-only.

An important nuance: the current JWT strategy trusts the role inside the signed token until it expires. It does not re-read the user's role from the database on every request. If an admin changes an account's role, an already issued token may retain the older role until its expiry. This does not mean a student can edit their token: a changed token would fail the signature check.

## 5. Roles actually implemented

Source: `backend/src/users/user.entity.ts` and all feature controllers under `backend/src`.

The `UserRole` enum has three values: `admin`, `staff`, and `student`. There is no `department_head`, `head_master`, or attendance role in this source. A `Department` row groups students academically; it does not create a department head or give a user department-scoped authority. Public registration creates only a student account.

The admin role manages student creation and deletion, fees, mark entry and publication, materials, and hall tickets. Staff can list and edit student records, perform result lookup, and read materials, but staff cannot access admin-only fee or result mutation routes. Student requests are generally scoped to their own linked profile and related data. There are inconsistencies worth knowing: staff can use `PATCH /students/:id` to edit `currentSemester` and CGPA because the service only gives special protection to registration number and email; the controller does not provide department-scoped staff restrictions. If you later implement six heads, you need new role and department-scope checks rather than relying on the existing `staff` role.

The frontend may hide buttons by role. That is helpful for usability but it is not a security boundary. A curious user can send HTTP manually. The server's `@Roles` and ownership conditions are what must refuse unauthorized actions.

## 6. Registering a student with email and password

Source: `backend/src/auth/auth.controller.ts`, `backend/src/auth/dto/register.dto.ts`, `backend/src/auth/auth.service.ts`.

`POST /api/auth/register` accepts email, password, name, department, and age. The DTO requires a valid email; password length 8 to 72; name and department at least two characters; and integer age 16 through 100. The server trims and lowercases email, hashes the password with bcrypt cost 12, and performs a database transaction. It checks for an existing user email, finds or creates the department, saves a `users` row with role `student`, and saves a `students` row linked to that user with CGPA 0. Either both rows commit or the transaction rolls back.

```flow
Registration form > RegisterDto > bcrypt hash > transaction: user + department + student > response
```

An example body is `{"email":"a@example.edu","password":"ExamplePass123","name":"Asha Rao","department":"CSE","age":19}`. A successful response gives the new account's ID, email, and role; it does **not** return a JWT. The person must log in afterward. If the email is already registered, the service raises a conflict; a database unique violation with code `23505` is also translated into a readable conflict. The password is never stored as plain text in `users`; the `password_hash` column is normally excluded from TypeORM selects.

The new student record does not accept a semester from this public request. The `students.current_semester` database default supplies 1 when the column and migration are present. An administrator or staff editor can later change it through the current student update route. If your policy says only an admin should promote semesters, the current backend needs an additional check before relying on that rule.

## 7. Password login, session restore, and logout

Source: `backend/src/auth/auth.service.ts`, `backend/src/auth/auth.controller.ts`, `backend/src/auth/jwt.strategy.ts`, `frontend/src/services/api.js`.

`POST /api/auth/login` finds a user by case-insensitive email and explicitly selects the hidden password hash. bcrypt compares the supplied password with that hash. If either the account or password is wrong, the service sends a generic `Invalid email or password` response; that avoids confirming which emails exist. On success it signs a token containing user ID, email, and role and returns both token and basic user data.

```flow
Email + password > users lookup > bcrypt.compare > sign JWT > frontend saves token
```

The frontend puts the token in local storage and attaches it to protected API requests. On reopening the page, it calls `GET /api/auth/me`. That endpoint is protected by `JwtAuthGuard` and echoes the token-derived user object. The current `/auth/me` does not query the database for a fresh profile. If the token expires or is invalid, the frontend's Axios response interceptor removes it when a matching authenticated request receives 401 and dispatches a session-expired event. Logout on the frontend removes the stored token. A logged-out browser is not the same thing as deleting the account.

Since the token is in local storage, JavaScript running on the same origin can access it. Avoid injecting untrusted HTML or script into the frontend. Also remember that `JWT_SECRET` is a backend secret; `VITE_` variables are exposed to browser code and must not contain it.

## 8. Google sign-in is an identity path, not automatic enrollment

Source: `backend/src/auth/auth.service.ts` and `backend/src/auth/auth.controller.ts`.

The frontend obtains a Google ID credential and sends it to `POST /api/auth/google`. The backend uses Google's verifier with the configured `GOOGLE_CLIENT_ID` as the expected audience. It requires a verified email. Then it finds an existing local user by email or creates a new `users` row with student role and a random, hashed password. It issues the same type of app JWT used by password login.

```flow
Google credential > verify signature + audience + email > local user > app JWT
```

The important distinction is that a brand-new Google user gets a **user account**, but this method does not create a `students` profile. Other code may later link an existing unclaimed student profile with the same email when the student list is requested. If no matching student profile exists, student features that require one can show a missing-profile condition. This explains why “I logged in with Google” does not necessarily mean “my academic record is complete.” The backend also returns fixed error messages for several verifier failures instead of exposing Google library exception text that might contain credential details.

## 9. The special initial admin account

Source: `backend/src/auth/auth.service.ts`, `backend/src/seed-admin.ts`.

`AuthService.onModuleInit()` runs during backend startup. It requires `ADMIN_EMAIL` and `ADMIN_PASSWORD` from the server environment. If the configured email already exists, it overwrites that user's password hash and role with admin. Otherwise, it creates an admin user. This means restarting with a different configured password refreshes the account credentials. Missing values cause startup to throw an error. This behavior is separate from public student registration and should be understood before changing environment files.

```flow
Backend startup > read ADMIN_EMAIL/PASSWORD > hash password > create or refresh admin
```

The repository also has a `seed:admin` script, but the startup hook is part of the current application itself. Do not tell a new operator that the seed script is the only way to get an admin. Be careful with shared `.env` files: a collaborator's values can cause surprising admin-account changes on startup. The API should never return the configured password or its hash in a response.

## 10. Users, profiles, and departments are three different things

Source: `backend/src/users/user.entity.ts`, `backend/src/students/student.entity.ts`, `backend/src/departments/department.entity.ts`, `backend/src/students/students.service.ts`.

A `users` row is a login account: it has email, password hash, role, and creation time. A `students` row is an academic record: it has name, email, registration number, age, CGPA, current semester, and links. A `departments` row gives a normalized department name. `students.user_id` links a student profile to a login account and may be null. `students.department_id` connects the profile to a department. These two foreign keys answer different questions: who owns the profile and which program the student belongs to.

```flow
users.id > students.user_id > students.department_id > departments.id
```

Consider an admin who adds Asha to the student register before Asha signs up. The student row can exist without a user link. If a matching, unlinked account exists when the admin creates the profile, the service attaches it. If Asha logs in as a student and requests the student list, the service looks for an unlinked profile with the same email and attaches the account. After that, student list and detail queries use the linked user ID to limit what Asha sees. Email matching is convenient, but it assumes the email uniquely and safely identifies the intended owner. Future registration flows should make this relationship explicit.

## 11. Student list, search, and pagination

Source: `backend/src/students/students.controller.ts`, `backend/src/students/students.service.ts`.

`GET /api/students` accepts optional `page`, `limit`, `search`, and `cgpa_min`. The service converts page and limit to numbers, forces page to at least 1, and caps limit at 100. It builds a query joining student, user, and department. Search checks name, email, registration number, and department name without case sensitivity. A valid numeric CGPA minimum adds another filter. It sorts by student ID, then uses `skip` and `take` for one page.

```flow
GET /students?page=2 > filtered database query > records + total count > UI page 2
```

The response shape is `{data, page, limit, total, totalPages}`. If 73 records match and limit is 8, the first nine pages have 8 records and the last has 1. `totalPages` is calculated from the total count. A student role gets an extra condition that the joined user ID must equal the caller's ID, so search terms and page changes cannot turn the endpoint into a list of other students. Staff and admin see the broader register. This is data scoping in the query itself, stronger than hiding rows afterward in the browser.

`GET /api/students/:id` separately loads one profile and rejects a student role when the profile's linked user ID is someone else. IDs in the path pass through `ParseIntPipe`, so `/students/banana` fails before reaching the service. A missing numeric ID produces 404.

## 12. Creating, updating, and deleting student records

Source: `backend/src/students/students.controller.ts`, `backend/src/students/students.service.ts`, `backend/src/students/dto/create-student.dto.ts`.

Only admins can `POST /api/students` or `DELETE /api/students/:id`; admins and staff can `PATCH /api/students/:id`. Create uses a transaction, finds or creates a department, checks whether a matching user account without a profile exists, saves the student, then returns public fields. The DTO requires name, email, department, and age; CGPA, registration number, and current semester are optional. The semester range is 1 to 8. The database may assign a registration number with its SQL trigger, and the service rereads it when the save return value does not include it.

```flow
Admin create form > validated profile > find department/account > save students row > public response
```

Update loads the student and relations inside a transaction, optionally changes department, assigns submitted fields, and saves. The service forbids non-admin changes to `registrationNumber`. It removes `email` from a staff update body instead of applying it. Other fields, including `currentSemester`, are currently not admin-only. If the user wants sole admin power over semester promotion, a backend rule must be added. The DTO's optional fields also mean a PATCH body need only include the field being changed.

Before delete, the service counts fee transactions for that student. If any exist, it raises a conflict rather than deleting the record. The fee entity's foreign key also uses `onDelete: 'RESTRICT'`, reinforcing the rule in the database. Deleting the student profile is not the same as deleting the login account. A deletion may also affect marks or tickets through other database foreign-key behavior, so production deletion deserves a full policy, backup, and audit design.

## 13. Why a transaction matters

Source: `backend/src/auth/auth.service.ts`, `backend/src/students/students.service.ts`.

A database transaction treats a group of changes as one unit. In email registration, the backend creates or finds a department, inserts a user, and inserts a student. If the student insert fails after the user insert, a transaction rolls the user insert back. Without it, the app could leave a login account with no intended academic profile. Student create and update also use transactions so linked changes happen coherently.

```flow
BEGIN > update linked rows > COMMIT if all work > ROLLBACK if any step fails
```

Transactions do not automatically coordinate the file system. For example, an uploaded PDF may already have been written to disk by Multer before a database insert fails. The current materials code does not show a universal cleanup transaction across database and files. This is why a complete backup and repair plan must include both PostgreSQL and upload directories.

## 14. Fee records: a ledger, not one number

Source: `backend/src/fees/fee-transaction.entity.ts`, `backend/src/fees/fees.controller.ts`, `backend/src/fees/fees.service.ts`, `backend/src/fees/dto/create-fee.dto.ts`.

Each fee is its own row with student link, description, amount, due date, status, payment time, and creation time. This supports several fees per student and preserves history. The amount is PostgreSQL numeric with two decimal places; the entity represents it as a string because JavaScript floating-point numbers can be imprecise. The API response converts it to a number for the UI. Status is either `PENDING` or `PAID`.

```flow
Admin creates fee > PENDING ledger row > student sees row > Admin marks PAID
```

`POST /api/fees` is admin-only. The DTO requires a positive student ID, description from 2 to 120 characters, amount at least 0.01 with at most two decimals, and a strict `YYYY-MM-DD` due date. The service also rejects a date before today using the Asia/Kolkata campus date and rejects a nonexistent student. A newly created fee is always pending with no `paidAt`. For example, an admin creates an `Exam Fee` of 675.00 due 2026-12-10 for student 15; it appears in that student's ledger after the UI reloads.

`PATCH /api/fees/:id/status` is also admin-only. Setting `PAID` writes the current time to `paid_at`; setting `PENDING` clears it. This is an administrative status change, not proof of an actual online payment. There is no payment processor in this code. If the fee ID does not exist, the service returns 404. The API can list fees with page, limit (maximum 100), search, and status filter. For students it joins through the linked user and only returns that student's fee rows. `GET /api/fees/totals` similarly scopes counts and sums.

## 15. Subjects, marks, and the difference between draft and released

Source: `backend/src/results/results.controller.ts`, `backend/src/results/results.service.ts`, `backend/sql/semester-results.sql`.

A **subject** is a catalogue entry with a semester, code, name, department association, and mark limits. A modern **mark** links one student to one subject and stores internal and semester/external components. The database unique pair `(student_id, subject_id)` prevents duplicate modern rows for that combination. A **draft** is entered but not published. Publishing means the student may see the modern result. These are separate concepts: creating a subject does not create a mark, and entering a mark does not publish it.

```flow
Department + semester > subject catalogue > student-subject mark > publish semester > student result
```

The controller exposes authenticated subject reads and admin-only catalogue mutations such as creating subjects, configuring a department course, and adding a department subject. `GET /api/results/subjects` does not have an explicit `@Roles`, so any authenticated role can reach it. `GET /api/results/marks` is admin-only and can include drafts. `GET /api/results/statuses` is admin-only and returns publication status by student and semester, including imported history. The controller limits a batched status request to at most 100 student IDs.

The service uses parameterized SQL such as `$1` and `[studentId]`. This tells the database to treat a value as data rather than concatenated SQL syntax. It is especially important for search text, registration numbers, and IDs supplied by callers. Dynamic fragments in this code are constructed from fixed, server-controlled strings rather than raw client SQL.

## 16. Entering a modern mark and calculating a grade

Source: `backend/src/results/results.service.ts`, `backend/src/results/dto/save-mark.dto.ts`.

`POST /api/results/marks` is admin-only. The DTO requires positive `studentId` and `subjectId` and nonnegative integer `internalMark` and `semesterMark`. The service then verifies that both records exist, that a department-specific subject belongs to the student's department, and that internal is at most 40 and external at most 80. It upserts the student-subject row: if it already exists, it updates the values rather than inserting a second copy.

```flow
Admin saves scores > validate student/subject > reset semester draft > upsert mark > calculate display grade
```

The calculated score is `internalMark + semesterMark * 0.75`. Why multiply external by 0.75? The external entry has a maximum of 80, and 80 times 0.75 is 60. Combined with up to 40 internal points, the result is out of 100. If internal is 30 and external is 80, the total is 30 + 60 = 90. The service calls that grade `O` and conduct `Passed With Distinction`. Grades step through O, A+, A, B+, B, C, and Fail. Conduct labels are another description of score bands; the calculation uses the unrounded percentage for the boundary decision.

**Critical publication behavior:** Before saving a correction, the service sets all existing modern marks for that student and semester to unpublished and clears their publication times. The corrected score is then saved. This prevents a partially corrected semester from remaining presented as fully released. It also means an admin must publish the semester again after an edit.

## 17. Publishing a result and updating CGPA

Source: `backend/src/results/results.controller.ts`, `backend/src/results/results.service.ts`.

`POST /api/results/publish` accepts student ID and semester and is admin-only. The service checks the student exists, sets all modern marks for that student in that semester to `published = TRUE` and stamps `published_at`. If no marks were entered, it refuses to publish. It then recomputes the student's `cgpa` from all published modern marks using the grade calculation divided by 10 and averaged. This makes CGPA derived from released modern rows, rather than a number the frontend independently invents.

```flow
Draft semester > Admin publishes > published_at set > CGPA recalculated > student lookup sees marks
```

If a later mark edit sends that semester back to draft, the current `saveMark()` path does **not** recalculate CGPA at that moment; CGPA recalculation is in `publish()`. That is a limitation to understand when interpreting the profile value between correction and republication. Also, imported historical marks have a separate representation and are not part of the modern CGPA query shown here. Avoid claiming that the stored CGPA reflects every imported historical mark unless a separate migration or calculation proves that.

## 18. Imported historical marks are a separate source

Source: `backend/src/results/results.service.ts`, `backend/sql/imported-internal-marks.sql`.

The database can contain `student_marks`, an older marksheet table keyed by registration number (`reg_no`) with semester number, course code, course name, score, and an optional imported internal mark. The newer `semester_marks` table links by student and subject IDs and has publication flags. They are not duplicate schemas. `ResultsService.lookup()` can retrieve both. When a modern semester is published, that semester's imported sheet is replaced in the returned result; other historical semesters remain visible.

```flow
Registration number > modern published terms + imported older terms > combined marksheet
```

For a student role, lookup adds `students.user_id = caller ID`; typing another student's registration number is not enough to see their result. Admin and staff can use the lookup route without that student-owner restriction. The controller sends `Cache-Control: no-store` for the lookup response so a browser or proxy should not retain that sensitive response as a reusable cache item. The service has fallback behavior when modern schema elements are missing, but that is not a substitute for deploying the expected schema.

Admins can patch an imported mark by ID via `PATCH /api/results/imported-marks/:id`; `GET /api/results/imported-internal` can help populate a modern entry view. The source handles missing optional imported tables in some reads. Do not run a merge by simply inserting all legacy rows into modern marks: the meaning and keys differ.

## 19. Materials: metadata in PostgreSQL, bytes on disk

Source: `backend/src/materials/materials.controller.ts`, `backend/src/materials/materials.service.ts`, `backend/src/common/storage/file-storage.ts`, `backend/sql/material-hallticket-forum.sql`.

The Material Forum has three types in one `course_materials` table: `note`, `pyq` (previous year question paper), and `model`. A row stores subject ID, type, title, optional paper label, original filename, server file path, uploader, and timestamps. The PDF bytes are not inside that row; they are placed in an `uploads/materials` directory relative to the backend process working directory. That is why transferring only a SQL dump to another computer would not make uploaded notes readable.

```flow
Admin selects PDF > Multer writes disk file > metadata insert > protected file GET > student reads PDF
```

`POST /api/materials` accepts multipart form data: regular fields plus a `file` part. The upload interceptor limits a file to 25 MiB and accepts the `application/pdf` MIME type. It gives the stored file a timestamp and random bytes in the name so simultaneous or duplicate original filenames do not collide. The create route requires a file and is admin-only. Admins can update metadata or replace a file through PATCH and delete through DELETE. Replacement and deletion attempt to remove the old file from disk after changing the row.

The read side is more widely available but still protected. Admin, staff, and student can list subjects and materials and request `GET /api/materials/:id/file`. A student cannot choose an arbitrary department or future semester: the service derives department and current semester from the linked profile, checks subject scope for listings, and repeats checks when serving the actual file. This last check is essential. If the list alone were filtered but file URLs were unprotected, someone could guess an ID and fetch another PDF. `mode=download` sets a download disposition; otherwise the response is inline for reading.

## 20. Hall tickets: session, schedule, template, ticket

Source: `backend/src/hallticket/hallticket.controller.ts`, `backend/src/hallticket/hallticket.service.ts`, `backend/src/hallticket/hallticket-pdf.ts`, `backend/sql/material-hallticket-forum.sql`.

Four related objects are easy to confuse. An **exam session** names a department-and-semester examination run. A **schedule** supplies actual subject dates and times. A **template** is an optional uploaded JPEG/PNG background used by the PDF renderer. An **issued hall ticket** is a saved PDF and database row for one student and one session. A session can exist without a ticket, and a previewed PDF is not yet an issued ticket.

```flow
Session + subject schedule + student + template > PDF preview > issue > hall_tickets row + saved PDF
```

Admin-only routes list departments, select students, list or create sessions, see session subjects, upload a template, preview, and issue. A new session contains name, department ID, semester 1-8, creator, and creation time. `studentsFor()` searches students in exactly that department and **current** semester and does not cap the list at 50. `buildTicketData()` verifies that the selected student belongs to the session department and has a registration number. It gathers subjects, a supported active template, and student details. The renderer (`hallticket-pdf.ts`) uses PDFKit and its own server-side logo asset; replacing a frontend logo does not automatically update the PDF.

The current schedule logic first reads explicit rows in `exam_session_subjects` for the session. If that set is empty, it falls back to `exam_timetable` joined to matching department and subject codes. That distinction matters when inspecting a SQL export: there can be two schedule sources, with an explicit session schedule taking priority. `issue()` refuses an empty schedule, writes the rendered PDF under uploads, and upserts a unique student/session row. Reissuing replaces the path and tries to delete the previous file. The error message still mentions `exam_timetable` even when the explicit table was also checked.

## 21. Student hall-ticket eligibility and file access

Source: `backend/src/hallticket/hallticket.service.ts`, `backend/src/hallticket/hallticket.controller.ts`.

`GET /api/hallticket/mine` is student-only. It finds the profile linked to the logged-in user. The first gate is a registration number. Next, it looks for any **pending** fee whose description contains `tuition`, then any pending fee containing `exam`. After that, a semester-2-or-later student needs at least one published modern result row for the previous semester. Semester 1 skips the previous-semester check. Finally it finds the latest session for the student's department and current semester, then looks for an issued ticket.

```flow
Own profile > registration number > tuition/exam checks > previous result > current session > issued ticket
```

The endpoint returns statuses such as `missing-registration`, `tuition-pending`, `exam-fee-pending`, `results-pending`, `no-session`, `not-issued`, or `issued`. This is a staged explanation for the student UI. **Current policy nuance:** the fee check treats “no matching pending fee” as clear even when no matching fee was ever created. It matches description text, not a formal fee type. The previous-result gate checks whether at least one previous-semester modern row is published, not whether every required subject is complete. These are real business-rule limitations, not database facts.

`GET /api/hallticket/:id/file` allows admin and student roles. For a student, it verifies the ticket belongs to their linked user ID and checks the previous-semester result again. In the inspected code, this direct file endpoint does not repeat the tuition and exam fee gates used by `/mine`. If a student already knows a valid own ticket ID and a fee later becomes pending, the direct file route's logic is narrower than the status route. Treat that as a review item if strict fee blocking is intended. The endpoint streams the saved PDF; it does not regenerate it on every download.

## 22. Dashboard data is computed, not manually typed

Source: `backend/src/dashboard/dashboard.controller.ts`, `backend/src/dashboard/dashboard.service.ts`.

The dashboard has two protected routes. Admin and staff can call `GET /api/dashboard/summary`; students call `GET /api/dashboard/me`. The summary starts with student totals, missing registration numbers, profiles without accounts, department count, and material counts. For staff, the method returns that base. Admin receives more: pending and paid fee counts and amounts, overdue and due-soon amounts, upcoming dues, draft/published/released result terms, hall-ticket counts and timetable/template status, and recent events. The due-soon window is seven days measured using the Asia/Kolkata campus date.

```flow
Several read-only queries > counts and money > JSON summary > dashboard cards
```

The student route first finds a profile by `user_id`. If none exists, it returns `{linked:false}`. If linked, it gathers the student's own profile, fee counts, next due fee, published semesters from modern and imported marks, and accessible material totals. This server-side scoping matters: the frontend does not ask for an arbitrary student ID. Optional schema queries catch missing-table or missing-column PostgreSQL errors and return a null section rather than inventing a zero. A **zero** means the table was queried and contained no matching rows; **null** can mean the optional feature schema was unavailable. Those are different states in the UI.

## 23. How to read a controller as an API map

Source: `backend/src/auth/auth.controller.ts`, `backend/src/students/students.controller.ts`, `backend/src/fees/fees.controller.ts`, `backend/src/results/results.controller.ts`, `backend/src/materials/materials.controller.ts`, `backend/src/hallticket/hallticket.controller.ts`, `backend/src/dashboard/dashboard.controller.ts`.

Open a controller and read the class annotation first: `@Controller('fees')` establishes the feature path. Add the global `/api` prefix. Then look at each method annotation: `@Get()`, `@Post()`, `@Patch(':id/status')`. Look at `@UseGuards` on the class or method. Look at `@Roles` on the method. Finally read the parameters: `@Body()` comes from JSON or multipart fields, `@Param()` comes from a URL segment, `@Query()` from `?key=value`, and `@Req()` includes the authenticated user.

```flow
@Controller('fees') + @Patch(':id/status') > PATCH /api/fees/:id/status
```

You can build a personal route inventory from this recipe. For example, the fee status route takes a numeric ID from the URL and a DTO body such as `{"status":"PAID"}`. It requires admin role. The controller then delegates to `FeesService.updateStatus`. If you stop reading at the controller, you know who may call it and how to call it, but not the full database behavior. Follow the method into its service to learn about timestamps and missing-ID handling.

## 24. Worked request: create a fee from beginning to end

Source: `frontend/src/App.jsx`, `frontend/src/services/api.js`, `backend/src/fees/fees.controller.ts`, `backend/src/fees/dto/create-fee.dto.ts`, `backend/src/fees/fees.service.ts`.

Suppose an admin selects student 15, an exam fee description, amount 675, and a future due date. The frontend sends `POST /api/fees` with a Bearer token. Nest's JWT guard verifies the signature and expiry, then RolesGuard checks admin role. The validation pipe checks amount, date format, and other DTO fields. `FeesService.create` rejects past due dates using the campus date, looks up student 15, and writes a pending row. It returns a response with student name and department so the frontend can update or reload the ledger.

```flow
Form submit > Axios + token > guards + DTO > FeesService.create > fee_transactions INSERT
```

If student 15 does not exist, the response is 404. If the amount is `-10` or date format is wrong, it is a validation failure. If a student token calls this route, it is 403 before fee creation. If the token is expired, it is 401 before role evaluation. Following a request in this order helps you locate a bug. A 400 points toward input or validation; a 401 toward login/token; a 403 toward permission; a 404 toward a missing referenced record; and a database error toward schema or connection. These are diagnostic hints, not absolute guarantees.

## 25. Worked request: a student looks up results

Source: `frontend/src/ResultsPanel.jsx`, `backend/src/results/results.controller.ts`, `backend/src/results/results.service.ts`.

Suppose Asha enters her registration number on the results screen. The frontend sends `POST /api/results/lookup` with a body containing `registrationNumber` and a Bearer token. The route returns 200 on success and sets `Cache-Control: no-store`. The service uses the number **and the caller's user ID** in the student query. It reads published modern marks and relevant imported history. The response carries student identity and an array of marks for the UI to group into a marksheet.

```flow
Registration number + token > ownership-scoped SQL > modern/imported marks > marksheet JSON
```

If Asha enters someone else's valid number, the ownership-scoped query finds no matching student for her user ID. The service returns “No matching student record was found.” If an admin performs the same lookup, the service does not apply Asha's ownership condition because that role is allowed to inspect records. This is why role and record ownership are related but different concepts. The mere fact that a registration number is hard to guess is not an access-control rule.

## 26. Troubleshooting backend startup and requests

Source: `backend/src/main.ts`, `backend/src/app.module.ts`, `backend/src/auth/auth.service.ts`, `frontend/src/services/api.js`.

When the backend does not start, work from the earliest dependency outward. First check whether another process owns port 3000. Then check that PostgreSQL is running and `.env` points to the intended host, port, database, username, and password. Then check whether the required initial-admin variables are set. Finally inspect schema errors: `synchronize:false` means code compilation does not create missing tables or columns. A frontend message saying “network error” may mean no API listener, incorrect API URL, a CORS mismatch, or a server crash; it does not by itself identify which one.

```flow
Port and process > database connection > environment > schema > endpoint response
```

For a single failing action, open the browser Network panel or inspect the server console. Record the exact method, URL, status, and response body. Check the corresponding controller route, guard, DTO, and service. A 401 after login may be an expired token; a 403 can be the wrong role or record owner; a 400 often points to DTO or business validation. If an uploaded PDF's database row exists but the download fails, remember that the file path on disk must exist too. Avoid changing production records just to diagnose a read path; use a backup or test environment.

## 27. How to test without claiming more than was tested

Source: `backend/src/**/*.spec.ts`, `backend/package.json`, `frontend/package.json`.

The backend uses Jest tests in `.spec.ts` files. Tests can construct services with mocked repositories or data sources to verify logic without a live PostgreSQL server. Controller tests can check route handling and permission-related behavior. A passing unit test does not prove that the actual database has every required table or that an uploaded PDF exists on disk. Build checks prove TypeScript compiles, which is yet another different question.

```flow
Unit tests > API integration checks > database migration check > browser journey
```

For meaningful coverage, test the boundaries: student cannot read someone else's profile or PDF; staff cannot publish marks; invalid fee dates are refused; saving a mark returns a semester to draft; publishing exposes only intended rows; a student without a profile sees a clear state; a hall ticket requires a schedule. After a database merge, compare schema, row counts, key constraints, and representative records before telling someone that “everything works.” A complete end-to-end verification also needs to start the actual API against a known database and exercise real browser flows.

## 28. Current limitations and future design questions

Source: `backend/src/users/user.entity.ts`, `backend/src/students/students.service.ts`, `backend/src/hallticket/hallticket.service.ts`, `backend/src/app.module.ts`.

The current implementation has three global roles, not six department-specific heads plus a master administrator. There is no attendance service or attendance table in `AppModule` or the inspected source. Staff student updates are not restricted to a specific department, and current semester is not admin-only. These are areas to design, not features to claim as already delivered.

The hall-ticket eligibility rule currently relies on fee description keywords and any published previous-semester modern result row; the direct file route does not recheck those fee gates. A robust academic policy may need structured fee categories, a complete-semester result criterion, and consistent checks at every access path. The `exam_session_subjects` table and `exam_timetable` fallback should be reconciled with the actual deployed database. A database dump plus the `uploads` directory is necessary to move file-backed content. Finally, the repo's SQL collection is not guaranteed to be a complete “create every table from empty database” migration set.

If you later build department-head workspaces, a practical design is to add a head assignment linked to one department, make the master admin assign or revoke that scope, and enforce the scope in every service query and write, not just sidebar navigation. Attendance should have its own class/session record, per-student attendance entries, editing rules, and audit trail. Those are proposed improvements, clearly separate from the code documented in the rest of this chapter.

## 29. A close reading of URL, header, body, and response

Source: `backend/src/main.ts`, `backend/src/fees/fees.controller.ts`, `backend/src/fees/dto/create-fee.dto.ts`, `backend/src/fees/fees.service.ts`.

Take this example: `POST http://localhost:3000/api/fees`. `POST` tells the server this is a write. `/api` is the global prefix. `/fees` selects the FeesController. The request header `Authorization: Bearer ey...` carries the signed login token. Another header, `Content-Type: application/json`, tells the server that the body is JSON. The body might be `{"studentId":15,"description":"Exam Fee","amount":675,"dueDate":"2026-12-10"}`. The controller obtains the body as a `CreateFeeDto`, the validation pipe checks its shape, and the service performs the database work.

```flow
Method + URL > headers > body > controller and service > status + JSON response
```

The **response** has its own status, headers, and body. On success, the JSON includes the created fee ID, student name, amount, and `PENDING` status. On failure, Nest sends an error status and a message. A frontend developer should not merely display “failed”; the status and message identify whether the token expired, a role was insufficient, the student ID was absent, or the due date was in the past. A backend developer should not assume the UI sent the right data; any client can call the endpoint. That is why the backend performs its own validation.

Compare a **query parameter** with a **path parameter**. `GET /api/fees?page=2&status=PAID` has optional query controls on a collection. `PATCH /api/fees/41/status` names a specific fee row. The string `41` is converted to a number by `ParseIntPipe`. When you inspect a request in browser DevTools, write down method, full URL, request body, response status, and response body. Those five items make debugging reproducible.

## 30. Data types and why conversion appears everywhere

Source: `backend/src/fees/fee-transaction.entity.ts`, `backend/src/fees/fees.service.ts`, `backend/src/students/student.entity.ts`, `backend/src/results/results.service.ts`.

The same idea can have different representations in different layers. An HTML input usually yields a **string**, even when it looks like a number. JSON has a numeric type, but a query parameter in a URL is still text. PostgreSQL `numeric(10,2)` is a decimal value suited to money; a JavaScript `number` is binary floating point. TypeORM therefore represents `FeeTransaction.amount` as a string when reading the entity, then `FeesService.toResponse` converts it to a number for the UI. This is why an amount can appear as `"675.00"` at one point and `675` at another without two different fees existing.

```flow
Form text > DTO number > PostgreSQL numeric > entity string > API response number
```

A database `date` such as a fee due date is a calendar date, not a timestamp. `paid_at` is a timestamp with time zone because it records an event moment. The fee service compares the due-date string with a campus-date string formatted in Asia/Kolkata; both have `YYYY-MM-DD` shape so lexical order matches calendar order. The dashboard's SQL also uses Asia/Kolkata for overdue and due-soon calculations. If two machines use different local time zones, the intended campus date should still be consistent.

An ID can also move through several representations: the path segment `"15"`, `ParseIntPipe` number `15`, SQL parameter `$1`, and PostgreSQL integer primary key. A DTO validator can ensure that 15 is positive, but the service must still ask whether row 15 exists. `null`, missing, and zero are also distinct. A null student link means no account is attached; ID zero is invalid; a missing JSON field means the caller did not send that field. Understanding these distinctions prevents many apparent “random” bugs.

## 31. SQL joins and parameterized queries in plain language

Source: `backend/src/results/results.service.ts`, `backend/src/materials/materials.service.ts`, `backend/src/dashboard/dashboard.service.ts`.

One table rarely contains every piece of a screen. A fee row knows its `student_id`, while the student's name is in `students` and the department name is in `departments`. A **join** tells PostgreSQL how to combine related rows for a query. `JOIN students st ON st.id = fee.student_id` does not copy the student into every fee; it follows the stored key at read time. Results join `semester_marks` to `students` and `subjects` for the same reason. A **left join** can preserve a student row even when no matching mark exists, letting the API say “student found, no marks yet.”

```flow
students.id + semester_marks.student_id + subjects.id > one marksheet row
```

The syntax `$1`, `$2`, and an argument array is a parameterized query. For example, `WHERE st.id = $1` with `[studentId]` tells PostgreSQL that the ID is a value. If the caller types characters that look like SQL, they remain input text instead of changing the command. Search patterns such as `%asha%` are also passed as values. This is a core safety habit when writing backend queries.

`COUNT(*)`, `SUM(amount)`, and `GROUP BY` make dashboard summaries. A count of rows answers “how many?” A sum answers “how much?” `GROUP BY` makes one result per grouping, such as one per material type or student-semester. The dashboard uses filtered counts: `COUNT(*) FILTER (WHERE status = 'PENDING')` counts only matching rows within the query. These are computed views of stored data, not separate columns that must be updated by hand after each fee write.

## 32. The difference between a file, a path, and a database row

Source: `backend/src/common/storage/file-storage.ts`, `backend/src/materials/materials.controller.ts`, `backend/src/materials/materials.service.ts`, `backend/src/hallticket/hallticket.service.ts`.

A student sees a document title and a download button, but there are several objects underneath. The browser initially has the selected local PDF. On upload, Multer writes bytes to the backend's disk, creating a path like `uploads/materials/<generated-name>.pdf`. PostgreSQL stores that path and metadata in `course_materials`. A later `GET /api/materials/:id/file` checks access, reads bytes from the stored path, and streams them to the browser. The returned bytes are the document; the database row is the index that tells the app where to find it.

```flow
Local PDF bytes > backend uploads folder > database file_path > protected read stream > browser PDF
```

If you send your friend only the `.sql` database export, they may see the material titles but downloads can fail because their machine lacks the referenced files. If you send only the uploaded files, the app lacks the subject links, titles, and permissions stored in rows. A complete transfer requires a database export and the corresponding upload directory, with paths adjusted to the destination environment. Similarly, hall tickets are generated PDFs saved on disk and pointed to by `hall_tickets.file_path`.

The upload controller checks MIME type and size, but MIME is a claim from the upload request and is not a complete malware or file-content inspection. The current app is a campus prototype, so do not infer that it provides enterprise file scanning. It does, however, avoid exposing upload directories as a public static folder in the routes shown: reads go through authenticated controllers and service checks.

## 33. Error handling: validation, business rule, database, and file system

Source: `backend/src/main.ts`, `backend/src/students/students.service.ts`, `backend/src/fees/fees.service.ts`, `backend/src/materials/materials.service.ts`.

Errors can originate at different layers. The validation pipe might reject an age of `"nineteen"` or a fee with a negative amount. A service might reject a validly shaped but nonexistent student ID. A database unique constraint might reject a second registration number, and the service translates that specific constraint into a `ConflictException`. A file stream can fail if the database points to a missing file. These outcomes should not all be described as “database error.”

```flow
Input shape > permissions > business rule > database constraint > disk operation
```

Suppose `POST /students` fails. First ask whether the request reached the server. If not, check API URL, listener, CORS, and network. If it reached the server with 401, check the token. With 403, check admin role. With 400, inspect DTO field names and types. With 409, inspect uniqueness or deletion rules. With 500 or a PostgreSQL code, inspect the server log and schema. The location of failure determines the repair. Repeatedly retrying a write without knowing whether the first attempt committed can create duplicate work, especially where no idempotency key exists.

One subtlety in the current result service: `saveMark` first updates publication flags and then upserts the mark using separate `DataSource.query` calls, not one explicit transaction in that method. A failure between them could leave the semester in draft without the intended new value. This is still safer for student visibility than keeping an old published value, but it is not an atomic multi-statement correction. The admin can inspect and retry; a production design could wrap these statements in a transaction.

## 34. A practical learning exercise: trace three people

Source: `backend/src/auth/auth.service.ts`, `backend/src/students/students.service.ts`, `backend/src/fees/fees.service.ts`, `backend/src/results/results.service.ts`, `backend/src/materials/materials.service.ts`, `backend/src/hallticket/hallticket.service.ts`.

Create three fictional identities in your notes: **Asha, student**; **Ravi, staff**; and **Mina, admin**. Do not need to insert them into your real database to understand the code. Ask what each can do. Asha registers and receives a student role. She logs in, reads her own profile and fees, selects subjects from her department up through her current semester, and sees only her released marks. If she has an issued ticket, ownership checks prevent her from downloading another student's. Ravi can browse and update student records, but the results write routes and fee creation routes require admin. Mina can create students and fees, edit marks, publish semesters, upload PDFs, and issue tickets.

```flow
Asha: own data > Ravi: register edits > Mina: admin management
```

Now trace one record across tables. Asha's login is a `users` row. Her academic details are a `students` row linked by `user_id` and to a `departments` row by `department_id`. Fee rows link by `student_id`. Modern mark rows link her ID to subject IDs. Uploaded notes link to subject IDs. A hall ticket links her student ID and an exam session ID and points to a saved PDF. This exercise teaches the whole architecture more reliably than memorizing endpoints alone. Whenever the UI displays something surprising, ask which of those rows or files is its source of truth.

---

# Part III - PostgreSQL and the Data Model, Starting from Zero

This chapter explains what a database is before naming any table in this application. You can read it without knowing SQL. The examples are small invented rows used to explain relationships. They are **not** claims about records in your live PostgreSQL server. I inspected the repository's TypeORM entities, SQL scripts, and database-facing services on 30 November 2026. I could not connect to the live server from this environment, so every schema statement below is about source code and tracked SQL unless explicitly labeled otherwise.

## 1. Why does the app need a database?

Imagine keeping student details in a JavaScript variable in the browser. Reloading the page would erase them. Another user on another computer would have a different copy. A database is the long-lived shared store. The frontend asks the backend for data, and the backend asks PostgreSQL. PostgreSQL keeps the records after the browser or API process stops.

PostgreSQL is a *relational* database. It stores information in tables. A table resembles a spreadsheet, but there are important differences: it can enforce rules, connect rows between tables, support concurrent users, and execute queries. A table is a kind of record, a row is one record, and a column is one property. In `students`, a row represents one student profile, while `name`, `email`, and `current_semester` are columns.

```flow
Browser screen > Backend API > PostgreSQL tables > Backend response > Browser screen
```

The browser should not connect directly to PostgreSQL. Database credentials would be exposed to every visitor, and visitors could try arbitrary queries. In this app, NestJS is the intermediary. It validates requests, checks permissions, and decides which data to return.

## 2. A table, row, column, and data type

A table has a fixed column design called a schema. Each row follows that design. For example, the `students` table has an integer `id`, a text `name`, an integer `age`, and a small integer `current_semester`. PostgreSQL stores dates, timestamps, numbers, and Boolean true/false values differently. The type matters: an integer can be compared numerically, and a date can be ordered by calendar time.

Here is an invented display of three fields. It is **not** a command to create a table:

```text
students
+----+-------------+------------------+
| id | name        | current_semester |
+----+-------------+------------------+
| 17 | Asha        | 2                |
| 18 | Ravi        | 4                |
+----+-------------+------------------+
```

An important beginner distinction is `NULL` versus zero or an empty string. `NULL` means “there is no value stored.” A student's `registration_number` may be `NULL` while allocation is pending. Zero would be an actual number, and `''` would be an actual but empty string. The code checks for missing values in several places; those cases should not be confused.

**Look at the source:** `backend/src/students/student.entity.ts`, `backend/src/fees/fee-transaction.entity.ts`.

## 3. Primary keys: the database's identity tags

Most application tables have an `id` column declared as the *primary key*. A primary key is unique and identifies exactly one row. `students.id = 17` means student row 17. It is usually generated by PostgreSQL. Two students can share a name, but they cannot share the same primary key. The primary key is also what other tables use to point at this record.

Do not confuse a primary key with a registration number. `students.id` is an internal database identifier. `students.registration_number` is an academic identifier visible in workflows such as result lookup. Even if a registration number changes due to correction, the row ID should still identify the same database row. The app uses both for different purposes.

```flow
students.id = 17 > fee_transactions.student_id = 17 > that student's fee
```

**Look at the source:** `backend/src/students/student.entity.ts`, `backend/sql/student-registration-number.sql`.

## 4. Foreign keys: connecting tables

A *foreign key* is a column containing the primary key of a row in another table. `students.department_id` refers to `departments.id`. `fee_transactions.student_id` refers to `students.id`. PostgreSQL can reject a fee referring to a nonexistent student. This is called referential integrity.

Suppose department row 3 is `CSE`. Instead of storing the string `CSE` repeatedly in every student row, a student can store `department_id = 3`. One department can have many students. If the department name is corrected in one place, every linked student can display the corrected name. This is one-to-many: one department row, many student rows.

```flow
departments.id = 3 > students.department_id = 3 > many CSE students
students.id = 17 > fee_transactions.student_id = 17 > several fees
```

Some relationships are optional. `students.user_id` may be `NULL`, meaning the profile exists but has no linked login account. Some relationships are required: the Student entity says the department relation is not nullable. A profile and a login account are therefore two separate concepts in this app. This is why an admin-created student can exist before that person logs in.

**Look at the source:** `backend/src/departments/department.entity.ts`, `backend/src/students/student.entity.ts`, `backend/src/fees/fee-transaction.entity.ts`.

## 5. One-to-one, one-to-many, and many-to-one

These phrases describe how many rows can be connected. `users` and `students` are intended as a one-to-one account/profile link: one user can have one student profile and one student profile can point at one user. `departments` and `students` are one-to-many: one department has many students. From the student side, the same relation is many-to-one: many students belong to one department. `students` and `fee_transactions` are also one-to-many because one student can owe multiple fees.

A database diagram should be read as an answer to “how do I find the related row?” To find a student's department, read `students.department_id`, then find the `departments` row whose `id` matches. To find their fees, find every `fee_transactions` row with `student_id` equal to that student's `id`.

```flow
users 1 > 0 or 1 students > many fee_transactions
departments 1 > many students > many semester_marks
```

The zero-or-one wording matters. Some student rows may have no login; the dashboard even counts students with `user_id IS NULL`. Never infer that every student record can sign in.

**Look at the source:** four entity files in `backend/src/users`, `students`, `departments`, and `fees`; `backend/src/dashboard/dashboard.service.ts`.

## 6. UNIQUE, CHECK, NOT NULL, and defaults

These are rules attached to the database schema. `UNIQUE` prevents duplicate values. The User and Student entities mark email unique. The registration SQL adds a unique index on `registration_number`. `CHECK` limits a value: the material type can only be `note`, `pyq`, or `model`; `current_semester` must be between 1 and 8 in the tracked material/hall-ticket SQL. `NOT NULL` requires a value. A default supplies a value when an insertion omits that column: `current_semester` defaults to 1 and a new fee defaults to `PENDING`.

Validation also occurs in the API, but database rules are a second line of defense. A script, another application, or a bug could bypass a form. PostgreSQL still enforces constraints that were actually applied to it. Note the phrase *actually applied*: an SQL file on disk does not change the running database until someone runs it against the intended database.

```flow
Form validation > API DTO check > Service rule > PostgreSQL constraint
```

**Look at the source:** `backend/sql/material-hallticket-forum.sql`, `backend/sql/semester-results.sql`, `backend/src/students/dto/create-student.dto.ts`.

## 7. Indexes and why they exist

An index is a search aid. Think of the index at the back of a textbook: you can find a topic without reading every page. A database index can make certain lookups faster, especially on large tables. The tracked SQL adds indexes on `course_materials(subject_id, material_type)`, `exam_sessions(department_id, semester)`, `semester_marks(student_id)`, and other frequently filtered fields. A *unique* index also enforces that a value or combination cannot repeat.

Indexes are not free. PostgreSQL must update them when rows change, and they occupy space. That is why the relevant question is “which queries do we run often?” The material screen often asks for one subject and material type, making its composite index understandable. The registration-number lookup benefits from a unique index because the number identifies one student.

**Look at the source:** `backend/sql/semester-results.sql`, `backend/sql/material-hallticket-forum.sql`, `backend/sql/student-registration-number.sql`.

## 8. SELECT and JOIN: reading related data

`SELECT` reads rows. `WHERE` filters them. `ORDER BY` sorts them. `LIMIT` restricts the count. `JOIN` combines rows from related tables. The example below is read-only and illustrates how student names and department names meet. You can run it in pgAdmin's Query Tool **after choosing the correct database**; it does not change records.

```sql
SELECT s.id, s.name, d.name AS department
FROM students AS s
JOIN departments AS d ON d.id = s.department_id
ORDER BY s.id
LIMIT 10;
```

Read it from the middle: start with `students AS s`, match `departments AS d` where the IDs agree, pick three columns, sort, and show ten. The `AS` names are aliases; they make long expressions shorter. A `LEFT JOIN` differs: it keeps rows from the left table even when no matching row exists on the right. That is useful when looking for missing linked accounts or marks.

```flow
students row > match department_id to departments.id > combined display row
```

**Look at the source:** `backend/src/dashboard/dashboard.service.ts` and `backend/src/results/results.service.ts` contain joins used in real features.

## 9. Transactions: all-or-nothing work

A transaction groups several database operations. If all succeed, `COMMIT` makes them permanent. If one fails, `ROLLBACK` cancels the group. Imagine registering a user: first create `users`, then create `students`. If the second insert fails and the first remains, the person has a login with no profile. `AuthService.register` uses a TypeORM transaction to avoid that half-finished state.

The merge script also wraps its destination changes in a transaction. It can update students, insert new ones, replace imported marks, and add subject rows as a unit. Its source databases and fixed row counts are specific to a reviewed staging exercise; it is **not** a general-purpose migration to run against any database.

```flow
BEGIN > change A > change B > COMMIT or ROLLBACK
```

Transactions protect database rows, not arbitrary files on disk. A PDF written to `uploads` and a row written to `hall_tickets` cross two storage systems; if one fails, cleanup must be handled in code. This distinction matters when designing robust upload workflows.

**Look at the source:** `backend/src/auth/auth.service.ts`, `backend/scripts/merge-friend-db.cjs`, `backend/src/hallticket/hallticket.service.ts`.

## 10. What TypeORM does, and what it does not do here

TypeORM maps TypeScript classes called *entities* to PostgreSQL tables. The `Student` class names the `students` table and tells TypeORM which fields and relations it expects. `StudentsService` uses repository methods to query and save those entities. This is convenient for normal record operations.

The application also uses direct SQL. `ResultsService`, `MaterialsService`, `HallticketService`, and `DashboardService` call `DataSource.query(...)`. That is not a separate database; it is another way of using the same PostgreSQL connection. Direct SQL gives exact control over joins and aggregates but requires more careful schema awareness.

In `AppModule`, `synchronize: false` means TypeORM will **not** automatically make the database match entity classes on startup. The SQL scripts or another migration process must create or alter tables. Adding a property to `Student` alone does not create a column in PostgreSQL.

```flow
Entity class > TypeORM repository > PostgreSQL table
SQL text > DataSource.query > PostgreSQL table
```

**Look at the source:** `backend/src/app.module.ts`, `backend/src/students/students.service.ts`, `backend/src/results/results.service.ts`.

## 11. Before reading real tables: source versus live database

There are three different things to keep separate. First, *entity code* declares what TypeORM expects. Second, *tracked SQL files* describe schema changes someone can apply. Third, the *live PostgreSQL database* contains whichever schema and rows were actually created, restored, or migrated. Those are not automatically identical. For example, the result code refers to an imported `student_marks` table and the hall-ticket service refers to `exam_timetable`; this repository does not include a complete `CREATE TABLE` for both.

The current environment did not allow a read-only connection to the live database. Therefore, I can explain the source schema and show how to inspect your own database, but I cannot honestly claim its current row count, exact data, or complete table list. If you open pgAdmin, choose the intended database, then check Schemas > public > Tables. You can run the read-only inventory query below:

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY table_name;
```

For columns, use `information_schema.columns` filtered by `table_name`. These are catalog reads, not deployment commands. Never infer that a file named `.sql` has been “employed” merely because it exists or opens in VS Code.

**Look at the source:** `backend/src/app.module.ts`, `backend/sql`, `backend/src/results/results.service.ts`, `backend/src/hallticket/hallticket.service.ts`.

## 12. The four core TypeORM entities at a glance

The backend explicitly registers four entity classes with TypeORM: `User`, `Student`, `Department`, and `FeeTransaction`. They correspond to `users`, `students`, `departments`, and `fee_transactions`. Other tables such as `subjects`, `semester_marks`, `course_materials`, and `hall_tickets` are used through direct SQL. This difference affects how you find the code: for a fee column, open its entity; for a hall-ticket column, start with its SQL script and service queries.

```flow
users > students > fee_transactions
departments > students > semester_marks
subjects > semester_marks > published results
```

The four entity classes do not mean only four tables exist in the app. `AppModule` gives TypeORM an entity list, while direct SQL can use additional tables created by migrations or imported from an existing database. A beginner often mistakes an entity list for a complete database inventory. Here it is only the part TypeORM maps as classes.

**Look at the source:** `backend/src/app.module.ts`, `backend/src/users/user.entity.ts`, `backend/src/students/student.entity.ts`, `backend/src/departments/department.entity.ts`, `backend/src/fees/fee-transaction.entity.ts`.

## 13. `users`: login accounts, not academic profiles

`users` represents a person who can authenticate. Its tracked entity fields are `id`, `email`, `password_hash`, `role`, and `created_at`. `email` is unique. `password_hash` stores a bcrypt hash, not the original password. TypeORM's `select: false` means normal selections omit that field unless the code explicitly requests it for password verification. `role` is a string with code values `admin`, `staff`, or `student`; new users default to student.

The account table does not contain the student's name, age, semester, CGPA, or department. Those belong to `students`. An admin account may have no student profile, which is normal. A Google-created student account can also exist before the corresponding student profile is linked. This is why “I can log in” does not automatically mean “my profile and results are available.”

Try a read-only query in the correct database. Avoid selecting `password_hash` when exploring:

```sql
SELECT id, email, role, created_at
FROM users
ORDER BY id DESC
LIMIT 10;
```

**Look at the source:** `backend/src/users/user.entity.ts`, `backend/src/auth/auth.service.ts`, `backend/src/users/users.service.ts`.

## 14. `departments`: one row per named department

`departments` has a generated `id` and a unique `name` of up to 100 characters. One department row can have many student rows. For example, a row named `CSE` may be referenced by many students whose `department_id` equals that row's `id`. The frontend currently offers six standard names: CSE, IT, CIVIL, EEE, ECE, and MECH. The backend's registration and student creation code can find or create a department row by case-insensitive name after trimming whitespace.

This table is about curriculum grouping and reporting. It does **not** grant a person authority over a department. No `department_head` role or department-to-manager assignment exists in the inspected code. A future six-head workspace design would need additional identity, assignment, and authorization rules rather than merely six `departments` rows.

```sql
SELECT d.id, d.name, COUNT(s.id) AS student_count
FROM departments AS d
LEFT JOIN students AS s ON s.department_id = d.id
GROUP BY d.id, d.name
ORDER BY d.name;
```

This query counts student profiles in each department, including departments with zero students because of the left join. It does not change data.

**Look at the source:** `backend/src/departments/department.entity.ts`, `frontend/src/departments.js`, `backend/src/auth/auth.service.ts`.

## 15. `students`: the academic profile

The Student entity expects these stored fields: `id`, `name`, `email`, `registration_number`, `age`, `cgpa`, `current_semester`, `user_id`, and `department_id`. The email and registration number are intended to be unique. `current_semester` defaults to 1 in the entity and the tracked material/hall-ticket SQL adds a 1-through-8 check. `user_id` can be absent; `department_id` must identify a department. The entity returns a public object with name, email, registration number, department name, age, CGPA, and current semester, rather than exposing the related user record.

An admin can create a student record with no password. It is an academic profile, not necessarily a login. If a student signs up with the same email, the code can link the account and profile. Email registration creates both together in a transaction. Google sign-in can create only a user account first, and the student service later tries to link an unlinked same-email profile. Those are three different paths with different timing.

`current_semester` is particularly important. MaterialsService limits a student's subject access to semesters no greater than that field. HallticketService uses it to find the current exam session and to decide which prior result to check. A mistaken semester value therefore affects more than one screen. If you change it, verify the student and the intended academic term first.

```sql
SELECT s.id, s.name, s.registration_number, s.current_semester,
       d.name AS department, s.user_id
FROM students AS s
JOIN departments AS d ON d.id = s.department_id
ORDER BY s.id DESC
LIMIT 10;
```

**Look at the source:** `backend/src/students/student.entity.ts`, `backend/src/students/students.service.ts`, `backend/sql/material-hallticket-forum.sql`.

## 16. Why a student's `id`, `user_id`, and registration number differ

These three values are easy to mix up. `students.id` identifies the profile row inside PostgreSQL. `students.user_id` points to a row in `users` and links the profile to a login. `students.registration_number` is an academic identifier used by result lookup and imported historical marks. They are not interchangeable.

Imagine profile `id = 312`, linked account `user_id = 91`, and registration number `2026CSE0042`. A fee transaction points to student `312`. A JWT identifies user `91`. A historical imported mark may have `reg_no = '2026CSE0042'`. To show the right data to the right person, the backend must bridge these identifiers carefully. The result lookup adds a `user_id` condition for student callers; knowing the registration number alone does not authorize access.

```flow
JWT user 91 > students.user_id 91 > students.id 312 > fees and modern marks
students.registration_number > imported student_marks.reg_no > historical result
```

**Look at the source:** `backend/src/results/results.service.ts`, `backend/src/students/student.entity.ts`, `backend/src/fees/fee-transaction.entity.ts`.

## 17. `fee_transactions`: a ledger, not one balance field

Each row in `fee_transactions` is one charge or payment-status record. The entity maps `id`, `description`, `amount`, `due_date`, `status`, `paid_at`, `created_at`, and `student_id`. `amount` is PostgreSQL `numeric(10,2)`, suitable for exact decimal money values; TypeORM models it as a string because JavaScript's ordinary floating-point numbers can introduce rounding surprises. Status is `PENDING` or `PAID`. The service creates a fee as pending and may later update its status and payment timestamp.

Why multiple rows instead of a single balance in `students`? A student can have tuition, exam, and other fee entries with different due dates and histories. The ledger can answer “which fee is pending?” rather than only “how much is pending?” The Student entity and FeeTransaction entity specify `onDelete: 'RESTRICT'`, and StudentsService checks for fee rows before deleting a student. That protects fee history.

```sql
SELECT f.id, s.name AS student_name, f.description,
       f.amount, f.due_date, f.status, f.paid_at
FROM fee_transactions AS f
JOIN students AS s ON s.id = f.student_id
ORDER BY f.due_date, f.id
LIMIT 20;
```

**Look at the source:** `backend/src/fees/fee-transaction.entity.ts`, `backend/src/fees/fees.service.ts`, `backend/src/students/students.service.ts`.

## 18. `subjects`: the academic catalogue

The `subjects` table is created or modified by `backend/sql/semester-results.sql`. A row has an `id`, `semester`, `name`, `code`, `max_internal`, `max_semester`, and optional `department_id`. The code adds a semester check for 1 to 8, unique subject codes, and a unique semester/name index. Result marks point at a subject ID. Material files also point at a subject ID. Hall-ticket scheduling resolves subject codes and departments. That means a subject is a shared reference across several features.

Some subject rows are department-specific through `department_id`; the MaterialsService also permits generic rows with `department_id IS NULL`. The results service has admin operations for creating a subject, configuring a department course, and adding a department subject. Imported historical course codes can be represented by catalogue rows with `IMP-D...` codes. The physical code is longer than the paper's short course code because it needs to distinguish department and semester.

An important schema caveat: `semester-results.sql` includes an update/deduplication block that assumes `semester_marks` exists before that block runs, even though the file creates `semester_marks` later. That may work on an already prepared database but is not a trustworthy fresh-install script by itself. Review actual dependencies and stage the migration before applying it to a new database.

```flow
subjects.id > semester_marks.subject_id > mark for that course
subjects.id > course_materials.subject_id > notes and papers
```

**Look at the source:** `backend/sql/semester-results.sql`, `backend/src/results/results.service.ts`, `backend/src/materials/materials.service.ts`.

## 19. `semester_marks`: modern marks and publication

The modern result table is `semester_marks`. Each row points to a student and a subject and stores `internal_mark`, `semester_mark`, timestamps, `published`, and `published_at`. A unique pair `(student_id, subject_id)` means there should be only one current mark row for that student's subject. On save, ResultsService uses an upsert: insert if absent, update if present. It also marks the student's entire semester draft again before saving a correction.

The SQL gives both marks a nonnegative check. The service imposes tighter maximums: internal at most 40 and external at most 80. Publishing changes entered rows for one student and semester to `published = TRUE`. The student's lookup filters unpublished modern rows, while an admin can inspect drafts. The service recalculates `students.cgpa` from published modern rows after publishing.

Worked example: internal mark 30, external mark 72. The formula in ResultsService is `30 + 72 * 0.75 = 84`. The display grade for 84 is `A+`. It is not `30 + 72 = 102`, because the external component is scaled from 80 to 60. The database stores the raw components; the service computes the displayed total.

```sql
SELECT s.name AS student, sub.code, sub.name AS subject,
       sm.internal_mark, sm.semester_mark, sm.published
FROM semester_marks AS sm
JOIN students AS s ON s.id = sm.student_id
JOIN subjects AS sub ON sub.id = sm.subject_id
ORDER BY s.id, sub.semester, sub.code
LIMIT 20;
```

**Look at the source:** `backend/sql/semester-results.sql`, `backend/src/results/results.service.ts`.

## 20. `student_marks`: imported historical marks

`student_marks` is a different table from `semester_marks`. The code treats it as an imported, older marksheet source. ResultsService refers to columns such as `id`, `reg_no`, `sem_no`, `course_code`, `course_name`, `marks`, and `imported_internal_mark`; the staging merge script also handles `name`, `email`, and `dept`. The key link to a student is `student_marks.reg_no = students.registration_number`, not `student_id`. There is no full `CREATE TABLE student_marks` in the tracked SQL, so the exact live schema must be inspected on your machine.

Result lookup can combine modern and imported data. A newly published modern semester replaces the imported display for that same semester; imported terms can still fill other semesters. That preserves a student's history while new scores are entered through the newer workflow. Do not copy imported rows into `semester_marks` just because their names look similar. The two tables have different shapes, keys, grade meanings, and publication rules.

The `imported-internal-marks.sql` script adds `imported_internal_mark` with a 0-to-100 check. A separate `backfill-imported-internal-marks.sql` script fills missing values with **random** numbers. Random marks are not trustworthy academic results; treat that script as historical/test data handling, not a legitimate marks calculation. It must not be casually rerun in a production marks database.

```flow
students.registration_number > student_marks.reg_no > imported semester
students.id + subjects.id > semester_marks > modern published semester
```

**Look at the source:** `backend/src/results/results.service.ts`, `backend/sql/imported-internal-marks.sql`, `backend/sql/backfill-imported-internal-marks.sql`, `backend/scripts/merge-friend-db.cjs`.

## 21. `course_materials`: metadata points to PDFs on disk

This table supports Course Notes, Previous Year Questions, and Model Papers. It stores an `id`, `subject_id`, `material_type`, `title`, optional `paper_label`, `file_path`, `original_filename`, optional `uploaded_by`, and timestamps. `material_type` is constrained to `note`, `pyq`, or `model`. `paper_label` can hold a year/session such as `Nov 2025` for a paper; ordinary notes do not need it.

The database row is *metadata*. It does not contain the PDF bytes. The upload code places the file under the backend's `uploads` directory and stores its path in `file_path`. The protected file endpoint finds the row and serves bytes only after access checks. If you export only PostgreSQL and give the `.sql` file to a friend, their database will contain paths pointing at files that were not included. To transfer a complete working system, transfer or back up the corresponding uploaded files too, with permissions and paths considered.

```flow
Admin upload > PDF on server disk > course_materials row > protected download
```

The foreign key to `subjects` uses `ON DELETE CASCADE` for metadata. Deleting a subject can delete related material rows. A database cascade does not automatically delete physical PDF files from the filesystem. The application must manage that separately.

**Look at the source:** `backend/sql/material-hallticket-forum.sql`, `backend/src/materials/materials.service.ts`, `backend/src/common/storage/file-storage.ts`.

## 22. `exam_sessions`: naming one exam run

An exam session has `id`, `name`, `department_id`, `semester`, `created_by`, and `created_at`. It represents a run such as “November semester 4 CSE exams.” It does **not**, by itself, list exam dates. Its department and semester tell the service which group of students and schedule entries apply. The session foreign key to departments is restrictive: a department with sessions cannot simply be removed as though nothing depends on it.

The admin Hallticket Forum creates sessions and lists them. HallticketService selects students for a chosen department and semester from `students` and uses the student's current semester in the student-facing flow. A session for CSE semester 4 and a student currently recorded as CSE semester 3 are conceptually different cohorts. The picker filters by exact department and current semester; the ticket builder explicitly checks department and registration number. Read those distinct checks before assuming every mismatch is rejected by every method.

```flow
Department + semester + session name > exam_sessions row > candidate students
```

**Look at the source:** `backend/sql/material-hallticket-forum.sql`, `backend/src/hallticket/hallticket.service.ts`, `frontend/src/HallticketForum.jsx`.

## 23. `exam_session_subjects` and `exam_timetable`: two schedule sources

The tracked SQL creates `exam_session_subjects`. Its rows connect one session to one subject and contain `exam_date` and `exam_time`. `(exam_session_id, subject_id)` is unique, so a subject is scheduled at most once within that session. The current HallticketService first reads these *explicit* session subjects. If at least one exists, it uses them. If none exists, it falls back to a global `exam_timetable` table keyed by department and semester.

`exam_timetable` appears in service queries, and the service matches its `subject_code` to a subject catalogue code. However, there is no complete `CREATE TABLE exam_timetable` in the tracked `backend/sql` files. This is a concrete source-to-schema dependency. A fresh database built only from tracked SQL could fail when the fallback query runs or when the dashboard counts missing timetables. The right fix is a reviewed migration or restored schema, not inventing an exam date in the PDF.

```flow
Session > explicit exam_session_subjects > PDF schedule
Session > no explicit rows > exam_timetable fallback > PDF schedule
```

The number of subjects displayed in a session list may come from either source. The actual PDF uses the schedule returned by `scheduleFor`. To debug a blank timetable, inspect the chosen session ID, department ID, semester, and whether explicit rows exist before querying the fallback.

**Look at the source:** `backend/src/hallticket/hallticket.service.ts`, `backend/sql/material-hallticket-forum.sql`.

## 24. `hall_ticket_templates`: uploaded page backgrounds

Template rows store `id`, `file_path`, `original_filename`, `is_official`, `uploaded_by`, and `created_at`. The current service chooses the newest row by descending ID. It accepts only `.jpg`, `.jpeg`, or `.png` as an active background for rendering. The controller's upload filter likewise accepts JPEG or PNG MIME types. The word “template” here refers to an image placed behind the generated PDF content, not a complete editable document template.

If a row points to a missing file, the database may still say a template was uploaded, but the renderer cannot use that file. That is another reason a database dump and the `uploads` directory must be treated together. The renderer also embeds a separate logo asset located in backend source. Replacing a frontend logo does not automatically replace this server-side logo.

```flow
Admin image upload > uploads file > hall_ticket_templates row > PDF background
```

**Look at the source:** `backend/sql/material-hallticket-forum.sql`, `backend/src/hallticket/hallticket.service.ts`, `backend/src/hallticket/hallticket-pdf.ts`.

## 25. `hall_tickets`: the issued document record

An issued ticket row has `id`, `student_id`, `exam_session_id`, `file_path`, `is_official`, `issued_by`, and `issued_at`. `(student_id, exam_session_id)` is unique. Previewing a PDF does not insert this row. Issuing does: HallticketService creates the PDF, writes it to the server's uploads folder, and inserts or updates the one row for that student-session pair. If reissued, the stored path changes and the old file is removed on a best-effort basis.

The student's `/hallticket/mine` flow looks up a session matching the student's department and `current_semester`, then searches this table for their issued row. Its status can be “no session” or “not issued” even when some other student has a ticket. The file endpoint checks that the requested ticket belongs to the authenticated student's linked profile. It also repeats the prior-result rule for student downloads.

```flow
Admin preview > PDF bytes only
Admin issue > PDF file + hall_tickets row > student access
```

**Look at the source:** `backend/sql/material-hallticket-forum.sql`, `backend/src/hallticket/hallticket.service.ts`, `backend/src/hallticket/hallticket.controller.ts`.

## 26. How registration numbers are assigned

`student-registration-number.sql` adds `registration_number` to `students`, checks its allowed characters, and makes it unique. `auto-student-registration-number.sql` adds a one-row counter table and a trigger. A *trigger* is database code that runs automatically when a specified event happens. Here it runs before student insert or an update of registration number. When the new record lacks a number, it increments the counter and writes the resulting text into `registration_number`.

Why a counter table instead of `MAX(registration_number) + 1` on every insert? Two users can create students at nearly the same time. The single counter row serializes allocation so both do not choose the same next number. The script also initializes the counter to the highest numeric number already present and keeps previously used numbers retired after deletion. It backfills rows that still lack a number by updating each one to trigger allocation.

The trigger is a database object. Merely starting NestJS does not create it because `synchronize` is false. If the trigger was not applied to your database, registration may save a student with no number or code that depends on a number may show a missing-registration state. Verify the trigger in pgAdmin rather than assuming the file on disk changed the database.

```flow
New student without number > before-insert trigger > counter + 1 > stored number
```

**Look at the source:** `backend/sql/student-registration-number.sql`, `backend/sql/auto-student-registration-number.sql`, `backend/src/students/students.service.ts`.

## 27. The staging friend-database merge: understand its scope

`backend/scripts/merge-friend-db.cjs` is labeled as a one-time staging-only merge. It hard-codes the destination database `secure_student_merged_test` and the friend source `friend_import_test`. It checks reviewed counts before making changes: 668 target student rows, 1,261 friend student rows, and 52,521 friend mark rows. It matches students by both registration number and email and aborts if those identities disagree. It maps departments by name, then updates matching students, inserts missing students, replaces the imported `student_marks` rows, and adds historical subject codes. These destination operations are within a transaction.

This script does **not** mean your ordinary `secure_student_db` was automatically changed. It explicitly warns against pointing at that database. Nor does its presence prove it has been run on this machine. The earlier output of a merge is a separate historical event; to know what is in a live database now, connect read-only to that exact database and inspect its counts and records.

The script's `TRUNCATE TABLE student_marks RESTART IDENTITY` is destructive *within its staging destination*, even though the transaction could roll back if a later database step fails. It is not a generic “combine two SQL files” tool. A new friend dump or different row counts require a new comparison and merge plan.

```flow
Source A restored to staging > Source B restored to staging > identity checks
Identity checks pass > transaction in merged staging DB > verify counts and samples
```

**Look at the source:** `backend/scripts/merge-friend-db.cjs`.

## 28. How to read your actual database safely in pgAdmin

Before any query, inspect the server and database name in the pgAdmin tree. PostgreSQL can have several databases on one server: for example, a production database and a staging copy. Their table names may match even when their rows differ. Expanding the correct database, then `Schemas > public > Tables`, is read-only. Opening a `.sql` file in VS Code is also read-only; execution happens only if you run its statements in a database client.

These SELECT queries are safe examples for inventorying. They expose counts, not passwords or private student details:

```sql
SELECT current_database() AS connected_database;

SELECT COUNT(*) AS students FROM students;
SELECT COUNT(*) AS imported_marks FROM student_marks;
SELECT COUNT(*) AS modern_marks FROM semester_marks;
```

If a table does not exist in the selected database, its count query will error. That is useful evidence, not a reason to execute every SQL file blindly. Use a table inventory first. To inspect columns and types without guessing:

```sql
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'students'
ORDER BY ordinal_position;
```

You can also inspect constraints in pgAdmin's table tree. A safe investigation begins with the name of the connected database, then its tables and columns, then counts and a few sample rows. Keep screenshots of the database name in view when discussing differences with your friend.

## 29. Migration means changing schema deliberately

A *migration* is a controlled change to database structure or data. Examples in this repository include adding `current_semester`, adding `course_materials`, creating `semester_marks`, and adding the registration-number trigger. A migration is not the same as opening an SQL file. It must be executed against a chosen database, and the result should be checked. The project's `synchronize: false` setting deliberately avoids automatic schema edits when the API starts.

Order matters. A foreign key to `subjects` cannot be created before `subjects` exists. The result SQL assumes core `students` and `departments` exist and, in one dedup block, refers to `semester_marks` before its own create statement. The hall-ticket SQL depends on users, students, departments, and subjects. The repository README names base migrations under `backend/database/migrations`, but those files are not present in this checkout. Therefore, a fresh install requires recovering or writing a reviewed baseline schema, not just running the available additive SQL in arbitrary order.

```flow
Inspect current schema > back up > review dependency order > stage migration > verify
```

The verification should include table/column inventory, constraints, row counts, and one real feature path through the API. This is especially important when joining a friend's schema or data with yours.

**Look at the source:** `README.md`, `backend/src/app.module.ts`, `backend/sql/semester-results.sql`, `backend/sql/material-hallticket-forum.sql`.

## 30. Backups and restores: keep schema, data, and files together

A PostgreSQL dump can preserve table definitions and row data. It usually does not include PDFs or uploaded hall-ticket images stored outside PostgreSQL. A complete practical backup of this app needs at least the chosen PostgreSQL database and the backend `uploads` directory. It also needs the application source and configuration knowledge, though passwords should be transferred securely rather than copied into a public archive.

When merging databases, work in newly created staging databases. Restore your dump into one staging database and your friend's dump into another. Never overwrite the only copy of your data for an experiment. Inventory both schemas and counts. Decide which identity fields determine a matching student, what to do with conflicting emails/registration numbers, and whether imported marks should remain historical. Run the planned merge in a destination staging database, then test the app against that destination. Only after a verified backup and a tested result should you plan any production cutover.

```flow
Your backup + uploads > staging copy A > comparison
Friend backup > staging copy B > reviewed merge > verified destination
```

For a beginner, the crucial rule is that an `.sql` file can contain either safe reads or powerful writes. Read the first lines and search for `DROP`, `TRUNCATE`, `DELETE`, `UPDATE`, `INSERT`, `ALTER`, and `CREATE` before executing. Do not run a friend-provided file directly against the production database simply because its contents look plausible.

## 31. “My backend will not start”: database causes to check

Backend startup can fail before the first page loads. `AppModule` connects to PostgreSQL using environment values, and AuthService requires `ADMIN_EMAIL` and `ADMIN_PASSWORD` at module initialization. A missing database, closed port 5432, wrong username/password, absent table, or absent admin variables can stop startup. A port-3000 conflict is different: the API may have initialized but cannot listen because another process already uses that port. Read the first relevant error message instead of repeatedly changing unrelated settings.

The troubleshooting order is: confirm which database the backend's `.env` names, confirm PostgreSQL is running, confirm credentials and port, inspect whether required tables exist, then inspect the precise failing query or Nest error. Keep the password private. Do not paste `.env` into a chat or screenshot. If the API starts but a single page fails, inspect that endpoint and its table dependencies rather than treating it as a connection failure.

```flow
Backend error > connection? > schema? > missing config? > endpoint logic?
```

**Look at the source:** `backend/src/app.module.ts`, `backend/src/auth/auth.service.ts`, `backend/src/main.ts`.

## 32. What the database does not contain yet

The current source has `current_semester` on students, and admins can edit student records. It does **not** contain an attendance table, attendance session model, attendance API, or Attendance screen. It also does not define six department-head accounts with scoped department permissions or a “head master” super-role. The six department names are data values. A future design could add roles and an assignment table, but that is a new feature requiring schema, server authorization, UI, and tests.

Similarly, current examinations data includes subjects, modern marks, imported marks, exam sessions, timetables, and hall tickets, but those are not one generic `examinations` field on the student row. Relational design uses separate tables because one student can have many subjects, mark rows, sessions, and tickets. This avoids trying to squeeze a whole academic history into two text fields.

```flow
Implemented: students + semester_marks + exam_sessions + hall_tickets
Planned: attendance records + department-head assignments + scoped workspaces
```

Being precise about what exists helps you explain the app honestly and plan the next version. The exact live database might contain extra manually created tables, but the inspected repository does not implement these proposed features.

## 33. Follow one student through the database

Suppose Asha registers with email and password for the IT department. The backend creates a `users` row with student role, finds or creates the IT `departments` row, and creates a `students` row linking the two. If the registration trigger is installed and the number was omitted, PostgreSQL assigns a registration number. An admin can verify or change her current semester. Separate `fee_transactions` rows record tuition and exam fees. Her visible notes come from `course_materials` linked to subjects in her department and allowed semesters. Admin-entered marks live in `semester_marks`; old imported marks may remain in `student_marks`. An admin can create an `exam_sessions` row and issue an `hall_tickets` row whose PDF file lives under uploads.

```flow
users + departments > students > fees and materials > marks > hall ticket
```

Notice that there is no single “Asha object” containing everything. Each record type has its own table and primary key. The backend joins or queries them when needed. This design lets the portal answer focused questions: “What is her current semester?”, “Which fees remain pending?”, “Which marks were published?”, and “Does an issued ticket file exist?” When debugging, identify which of those questions failed and inspect its relevant table and service.

## 34. A beginner's read-only investigation worksheet

When someone says “the frontend is connected to the new DB,” verify the chain rather than trusting the label. First, find the frontend's API base URL. Next, find the backend's `DB_DATABASE` and other DB settings. Then connect pgAdmin to that database and run `SELECT current_database()`. Check the table inventory and a few counts. Finally, use the UI to request a known student and check that the API response corresponds to that same database. There can be multiple frontends, APIs, and databases on one laptop; a page that looks correct can still be pointing to an old backend.

```flow
Frontend URL > API process > backend .env DB_DATABASE > PostgreSQL database
```

Use this exact sequence for a student record:

1. In pgAdmin, connect to the intended database and note `current_database()`.
2. Read one student row by an exact registration number using a parameterized GUI or a carefully quoted SELECT; avoid editing the row.
3. Sign in to the app and search for the same registration number.
4. If the UI differs, inspect which API URL the frontend called and which database name the API process used.
5. Only after identifying the mismatch should you change configuration or plan a migration.

This worksheet is read-only. It does not “employ” an SQL file or merge anything. It turns a confusing database discussion into a traceable route from a screen to a particular row.

---

# Glossary: small words that unlock the big picture

Use this chapter while reading code. The examples refer to this repository. A term may have a broader meaning in other projects, but the definition here is enough to understand your app.

## The computer and the web

**Browser:** The program that displays the web app, such as Chrome. It runs the React JavaScript and shows HTML and CSS. It does not directly decide which database rows a student is allowed to read.

**Client:** Software that asks a server for something. In this project the browser is the main client. The Capacitor Android app also contains the React client inside a WebView.

**Server:** Software that listens for requests and responds. The NestJS backend is the API server. It can query PostgreSQL and read uploaded files.

**Localhost:** A name for the same computer. `http://localhost:3000` means a program listening on port 3000 on the machine making the request. On a phone, localhost means the phone, not your laptop.

**Port:** A numbered network entry point. Vite commonly uses 5173, Nest commonly uses 3000, and PostgreSQL commonly uses 5432 in local development. These are separate services.

**URL:** An address such as `http://localhost:3000/api/students`. Its parts tell the client which protocol, machine, port, and path to use.

**Origin:** The scheme, host, and port together, such as `http://localhost:5173`. CORS decisions use the origin, not just the page name.

**CORS:** Browser rules about whether a page from one origin may read a response from another. The Nest backend declares allowed origins. CORS does not authenticate a user.

**HTTP:** The protocol used by frontend and backend to exchange requests and responses. A request has a method and path; a response has a status code and optional content.

**GET, POST, PATCH, DELETE:** Common HTTP methods. In this app they generally mean read, create/action, partial change, and delete. The route implementation determines the precise effect.

**Endpoint:** One API method and path, such as `POST /api/results/publish`. A frontend page route such as `/results` is a different kind of route.

**JSON:** Text representation of structured data. `{ "id": 7, "name": "Anika" }` is a small JSON object. Axios turns many API responses into JavaScript objects.

**Status code:** The numeric outcome of an HTTP request. `401` means authentication failed, while `403` means the account is recognized but not allowed to perform that action.

## Frontend words

**HTML:** The structure of a page: headings, forms, buttons, and tables. React JSX describes HTML-like elements in JavaScript.

**CSS:** Rules for appearance and layout. The app has CSS files for registry, dashboards, results, and forums, plus utility classes.

**JavaScript:** The browser language used to handle clicks, values, requests, and rendering decisions. JSX is JavaScript with a convenient syntax for UI elements.

**React component:** A function that returns a piece of UI. `StudentRegister` is a large component; `ThemeSwitch` is a small one. Components can be nested.

**Props:** Inputs passed from a parent component to a child. App passes the current role to StudentRegister so it can choose which controls to display.

**State:** Values a React component remembers between renders, such as a selected semester or the current fee search text. Updating state tells React to render again.

**Render:** React's process of calculating what should appear on screen from state and props. Rendering does not by itself write anything to PostgreSQL.

**Effect:** Code run after rendering for work outside the UI calculation, such as fetching API data or registering a listener. Effects often clean up old requests.

**Ref:** A stable holder for a DOM element or mutable value that does not itself cause a rerender. A form can use a ref to focus a field.

**Controlled input:** An input whose displayed value comes from React state and whose `onChange` updates that state. This makes validation and form submission predictable.

**Router:** The tool that connects browser paths to views. This app uses React Router and selects pages inside App.

**Axios:** The HTTP client used by the frontend. The shared Axios instance supplies the API base URL and adds bearer tokens to protected calls.

**Blob:** Browser representation of binary data such as a PDF response. The material screen creates an object URL to read or save a protected PDF.

**Build:** A process that transforms frontend source into distributable files. Vite writes a `dist` folder, which Capacitor can package into a WebView.

**Vite:** The frontend development server and bundler. It gives fast local updates and creates the production web build.

**Capacitor:** A wrapper that places the web build inside a mobile app shell. The UI is still React; the wrapper does not automatically make the backend run on the phone.

## Backend and security words

**NestJS module:** A grouping of related controllers, services, and dependencies. `FeesModule` groups fee behavior; AppModule wires the feature modules together.

**Controller:** A class whose decorators define HTTP routes. It receives request values and calls a service. A controller should not be mistaken for the whole feature.

**Service:** A class with business logic and data access. `ResultsService.publish` changes publication state and recalculates CGPA.

**DTO:** Data Transfer Object, a class defining allowed request fields and validations. `CreateFeeDto` requires student ID, description, amount, and due date.

**Decorator:** Syntax beginning with `@` that attaches metadata to a class or method. `@Get`, `@Post`, `@Roles`, and `@Entity` are examples.

**Dependency injection:** Nest creates a service and supplies it to a controller or another service, instead of every class manually constructing its dependencies.

**Middleware or interceptor:** Request-processing code around a route. Multer's file interceptor receives multipart uploads before the controller method handles the file.

**Guard:** A Nest class that decides whether a request can enter a route. JWT and roles guards protect many routes in this project.

**Authentication:** Proving which account is making the request. A valid password or verified Google credential leads to a JWT.

**Authorization:** Deciding what that account may do or see. An admin role allows certain routes; student ownership checks narrow records further.

**Ownership check:** Logic that ties the requested record to the signed-in account. A student must not fetch another student's result simply by knowing a registration number.

**JWT:** JSON Web Token, a signed access credential sent in the Authorization header. It is issued after login and checked by the API.

**Bearer token:** The way the JWT is sent: `Authorization: Bearer <token>`. The token is sensitive and should not be pasted into public notes.

**Password hash:** A one-way representation of a password. Bcrypt creates and checks hashes; the database does not need the original password.

**Google ID token:** A credential Google issues for sign-in. The backend verifies its signature and intended audience before accepting it.

**Environment variable:** A configuration value supplied outside source code, such as `DB_DATABASE` or `JWT_SECRET`. Frontend variables beginning `VITE_` are exposed in the built client and must not contain secrets.

## Database words

**PostgreSQL:** The relational database system storing the app's persistent rows. It runs as a separate service from Nest and Vite.

**Database:** A named collection of related tables and other objects inside PostgreSQL. A SQL file is not itself a running database.

**Schema:** Definitions of tables, columns, constraints, indexes, triggers, and relationships. A schema change can require both SQL and code changes.

**Table, row, column:** A table groups one type of record, a row is one record, and a column is one field. `students.name` is a column; Anika's profile is a row.

**Primary key:** A unique row identity, often `id`. It makes references and updates unambiguous.

**Foreign key:** A column pointing to another table's primary key. `fee_transactions.student_id` points to a student row.

**Unique constraint:** A rule preventing duplicate values or pairs. One student-subject pair may have only one modern mark row.

**CHECK constraint:** A database rule restricting values. The tracked SQL limits semesters to 1 through 8 and material types to known values.

**Index:** A data structure that helps find rows efficiently, at some write/storage cost. Search and foreign-key columns often benefit from indexes.

**Join:** A query operation combining related rows. Joining fee_transactions with students lets the API return a student's name beside each fee.

**Transaction:** A group of database steps that succeeds or fails together. Registration uses one to avoid creating only half the needed records.

**Migration:** A reviewed change from one database schema state to another. Because TypeORM synchronization is disabled, applying required SQL is a deliberate step.

**Trigger:** Database code that runs automatically when a specified row event happens. The tracked registration-number SQL uses a trigger for allocation.

**Backup or dump:** A copy of database state for restoration or transfer. Uploaded PDFs are separate disk files and need their own backup.

**Legacy or imported data:** Records brought from an older or friend's model. `student_marks` and modern `semester_marks` have different structures and release behavior.

**ORM:** Object Relational Mapper. TypeORM maps some TypeScript classes such as Student and FeeTransaction to PostgreSQL tables. Other services here also run direct SQL.

**Parameterized SQL:** A query with placeholders such as `$1` and separate values. It helps keep user input from becoming executable SQL text.

**Upsert:** Insert a row if absent, or update it if a unique key already exists. Result marks and hall-ticket issuance use this pattern for one logical record.

---

# Worked journeys: practise tracing the entire system

The earlier chapters explain individual pieces. This chapter joins them. Treat each journey like following a package through a delivery network: identify where it starts, which checkpoints it passes, where it is stored, and what the user finally sees. You can perform the same exercise in VS Code by searching for the API URL and then the related controller method.

## Journey 1: a student registers with email and password

Start at the registration view in `frontend/src/AuthPage.jsx`. The screen asks for email, password, name, department, and age. In React, each visible field has a current value stored in state. When the student types, a change handler updates that state. When they submit, `frontend/src/App.jsx` sends an HTTP `POST` to `/auth/register` through the shared Axios client. Because Axios already has the base URL, the complete local address is normally `http://localhost:3000/api/auth/register`.

In `backend/src/main.ts`, the global validation pipe checks the incoming JSON against `RegisterDto`. An invalid email, short password, age outside the accepted range, or unexpected field should be rejected before the service tries to save data. The route in `backend/src/auth/auth.controller.ts` calls `AuthService.register`. The service normalizes the email, hashes the password with bcrypt, and opens a database transaction. It finds or creates a department, creates a `users` row with role `student`, and creates a `students` row linked through `user_id`.

Why a transaction? Imagine the first insert succeeds but the second fails. Without a transaction, the user could exist without the student profile expected by the app. A transaction groups the inserts: either they all succeed and commit, or they roll back. The student can then log in. Registration and login are separate actions in this code, so do not assume a registration response is already an access token.

```flow
Registration form > POST /api/auth/register > RegisterDto > AuthService transaction > users + students
```

Try explaining this journey aloud using only five words: **form, request, validation, transaction, rows**. Then expand each word into a sentence. That is a useful viva technique.

## Journey 2: a student signs in and opens their profile

The login form sends email and password to `POST /api/auth/login`. The backend does not compare the raw password with a stored raw password. It compares the submitted value with the stored bcrypt hash. If they match, it signs a JWT containing the user ID, email, and role. The frontend saves the access token in local storage, stores user state, and moves to the workspace. On a later page reload, `App.jsx` checks whether a token exists and calls `/auth/me` before showing a signed-in page.

Opening the student register sends `GET /api/students`. The frontend does not simply load all students and hide other rows. In `StudentsService.list`, the query is scoped to the linked user for a student account. The response contains a small list with only the permitted record. The frontend renders that result as My profile. If the profile is not linked, the code has a matching-email claim path for an unlinked record; this is a specific behavior to understand and review, not a general rule that all Google accounts have profiles automatically.

```flow
Password login > JWT > Bearer request > JWT guard > student-scoped query
```

There are two security decisions here. **Authentication** asks, “Which account is making the request?” **Authorization** asks, “May that account see this particular record?” A valid JWT answers the first question but does not automatically answer the second.

## Journey 3: an admin changes a student's semester

Suppose the student is in academic semester two but their profile says one. The admin opens the student editor in `StudentRegister.jsx`, chooses semester two, and saves. The frontend sends a `PATCH` request to `/api/students/:id`. The backend route allows admin and staff; the `UpdateStudentDto` limits the value to an integer between one and eight. `StudentsService.update` finds the record, applies permitted changes, and saves it. The `students.current_semester` column is the stored source of truth.

Why does this value matter? `MaterialsService.subjectsFor` prevents a student from browsing a later semester. `HallticketService.myTicket` looks for a session matching the student's current semester and department. If the semester is wrong, the screen can show the wrong materials or report that no hall ticket session exists. This is why a seemingly small edit has effects across modules.

```flow
Admin editor > PATCH /api/students/:id > DTO check > students.current_semester > materials + hall ticket
```

The existing code does not derive the current semester automatically from published results. An admin should check the student's actual enrollment state before changing it. A future enrollment-history table could make promotions more auditable, but it is not part of the current implementation.

## Journey 4: an admin creates a fee, and the student sees it

The fee form in `App.jsx` lets an admin choose a student, fee type, department, and due date. The screen computes the amount from the UI's current rate rules. Tuition rates differ by department; exam fees are computed per paper. The form sends a request to `POST /api/fees`. The backend validates student ID, description, amount, and date, checks that the student exists, and creates a `fee_transactions` row with status `PENDING`.

The student fee page later requests `GET /api/fees`. The backend scopes that query to the student's linked profile. The same row can affect dashboard totals, overdue calculations, and hall-ticket eligibility. When an admin marks it `PAID`, the fee row's status and paid timestamp change. The app tracks a fee as a record; it does not integrate with a bank or card processor in this source.

```flow
Admin fee form > POST /api/fees > fee_transactions PENDING > student ledger > admin marks PAID
```

A common beginner mistake is to put one `feePaid` Boolean on the student. That would lose the fact that a student may owe several fees with different amounts and due dates. A separate fee table preserves each transaction's history.

## Journey 5: an admin publishes a semester result

First, a subject must exist in the `subjects` catalogue for the right department and semester. The admin chooses a student and subject in the result workspace. The frontend posts internal and external marks. The backend checks that the student and subject exist, that the subject belongs to the student's department when department-specific, and that internal marks do not exceed 40 and external marks do not exceed 80. It upserts a row in `semester_marks`.

Saving or correcting a score resets all existing marks in that student's semester to draft. This matters because a published set should not silently contain a changed score that has not been released as a set. When the admin chooses Publish Result, the service requires at least one entered row, sets `published=true` and `published_at`, and updates CGPA from current-system published marks. A student lookup then includes published current marks and imported historical marks according to the service rules.

```flow
Subject catalogue > mark entry > semester_marks draft > publish action > student result lookup
```

Notice the difference between **saving** and **publishing**. Saving means the database has the new draft. Publishing means the student may see it. That distinction is a useful pattern in many real systems: draft articles, unapproved invoices, or unannounced schedules work similarly.

## Journey 6: an admin uploads a PDF course note

The admin first selects department, semester, and subject in Material Forum. They enter a title and choose a PDF. The frontend creates `FormData` and sends a multipart request to `POST /api/materials`. The controller uses Multer to receive a file, limits size to 25 MB, and checks the reported MIME type is `application/pdf`. The service checks that the subject exists and inserts a metadata row into `course_materials`. The uploaded bytes are stored under backend `uploads/materials`, using a generated filename.

A student later chooses the subject. The service derives the student's department and current semester from the linked profile. If access is allowed, it returns material metadata. When the student clicks Read or Download, a protected file route checks access again and streams the saved PDF. The browser turns that response into a temporary Blob URL for viewing or saving.

```flow
Admin PDF form > multipart upload > disk file + course_materials row > protected GET > student viewer
```

The database row and disk file must remain together. If you restore only PostgreSQL, the row may point to a missing PDF. If you copy only `uploads`, the browser will not know which subject the file belongs to. A complete backup for this feature includes both.

## Journey 7: an admin issues a hall ticket

The admin chooses or creates an `exam_sessions` row for a department and semester, then selects a student. The current hall-ticket service looks for session-specific subjects first and can fall back to the older `exam_timetable` source when the session has no own subjects. A preview renders a PDF without creating an issued ticket. An issue action generates the PDF, writes it under uploads, and upserts the `hall_tickets` row for the student-session pair. The server-side PDF renderer uses a logo asset in `backend/src/hallticket/assets`; frontend logos do not automatically flow into this file.

When a student requests `/api/hallticket/mine`, the service returns statuses explaining missing registration, pending tuition or exam fee, missing previous-semester published result, missing session, or not-yet-issued ticket. Its fee checks currently match pending fee descriptions by keywords. When the status is issued, the student can request a protected file. The direct file endpoint performs ownership and a previous-result check; do not describe it as identical to every status gate in `/mine`.

```flow
Exam session + schedule > admin preview > issue PDF + hall_tickets row > student status > file
```

This journey crosses the most systems: student profile, department, semester, registration number, fees, results, exam schedule, template image, generated PDF, and authorization. If a hall ticket is not visible, check each prerequisite in that order instead of editing the PDF layout first.

## Journey 8: safely reason about a friend's SQL file

A SQL file is text containing instructions. Opening it in VS Code does not execute those instructions. Running it against PostgreSQL can create tables, change columns, insert data, update data, or delete data. The safe starting point is to read the file and classify each statement. `CREATE TABLE` changes schema. `ALTER TABLE` changes schema or constraints. `INSERT` adds rows. `UPDATE` changes existing rows. `DELETE` removes rows. `DROP` removes database objects. A file can contain all of these, so its extension alone tells you nothing about its effect.

To combine your database with a friend's database, first make a backup of yours. Restore the friend's dump into a separate staging database, never directly on top of the working database. Compare table definitions and keys; then compare sample rows and counts. Decide which source is authoritative for each field. For example, imported `student_marks` may have historical scores keyed by registration number, while your modern `semester_marks` has internal/external mark components and publication state. Those two models should not be blindly unioned or overwritten.

```flow
Your backup > separate staging restore > schema comparison > data mapping > reviewed migration
```

After a reviewed migration, verify counts, uniqueness, foreign keys, app login, student lookup, marks, materials, and hall-ticket flows. Export the resulting database only after those checks. A commit or frontend push does not automatically copy your laptop's PostgreSQL data to another machine; a database export and deployment process are separate work.

## A beginner's source-tracing checklist

When a feature is confusing, take one action and fill in these blanks. **Screen:** Which component shows the control? **Request:** Which API URL and method does it call? **Controller:** Which Nest route receives it? **Guard:** Which role or token is required? **Service:** Which checks and calculations happen? **Storage:** Which table or uploaded file changes? **Response:** What comes back? **Reload:** How does React show the new value? This is the entire full-stack loop in seven questions.

For an error, identify which link failed. A button that does nothing may be a React state issue. A network failure may mean wrong URL or stopped server. `401` suggests missing or expired token. `403` suggests permission or ownership. `400` suggests DTO or business validation. A PostgreSQL `relation does not exist` error means the schema is missing a required table. A file read error may mean database metadata points to a missing file. Diagnosing the layer first saves time.
