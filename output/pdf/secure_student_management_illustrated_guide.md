# Secure Student Management - Illustrated Guide

Source-checked on 30 Nov 2026. 70 PDF pages including cover. The notes describe repository code and tracked SQL, not a verified live database snapshot.

## 2. The system in one picture
**Area:** FOUNDATIONS  
**Flow:** Person > React view > Nest API > PostgreSQL  
**Source:** frontend/src/App.jsx; backend/src/main.ts

**Why:** A campus portal joins student profiles, fees, results, materials, and hall tickets in one signed-in workspace.

**How:** React renders the current page; the shared API client sends requests to Nest controllers; services read or write PostgreSQL.

**Example:** An admin adds a fee, then the student sees that pending fee in their own ledger.

**Remember:** The browser shows data; the server decides who may read or change it.

---

## 3. The repository map
**Area:** FOUNDATIONS  
**Flow:** frontend > API modules > SQL scripts > database  
**Source:** README.md; frontend/src; backend/src

**Why:** The repository has separate frontend and backend applications plus SQL scripts and an Android wrapper.

**How:** frontend/src holds React views; backend/src groups Nest feature modules; backend/sql contains additive schema work.

**Example:** Start the frontend in its folder and the API in its folder.

**Remember:** The README describes a starter state and mentions migrations not present in this checkout; use current source as truth.

---

## 4. People and permissions
**Area:** FOUNDATIONS  
**Flow:** Student > own data; Staff > limited records; Admin > management  
**Source:** backend/src/users/user.entity.ts; backend/src/common/guards/roles.guard.ts

**Why:** The implemented roles are admin, staff, and student.

**How:** A JWT identifies a user; route decorators select allowed roles; services also enforce ownership and data scope.

**Example:** A student can fetch their linked profile; an admin can create students and publish marks.

**Remember:** Six department-head workspaces and a head master role are ideas, not implemented roles.

---

## 5. The end-to-end request
**Area:** FOUNDATIONS  
**Flow:** Click > Axios > validation > guard > service > JSON  
**Source:** frontend/src/services/api.js; backend/src/main.ts

**Why:** This is the reusable mental model for every feature.

**How:** A component sends data, Nest validates the body, guards check identity and role, and a service executes domain logic.

**Example:** POST /api/fees creates a pending fee after checking the student and due date.

**Remember:** A successful UI click alone does not prove the database was updated; inspect the response and data reload.

---

## 6. Local startup sequence
**Area:** FOUNDATIONS  
**Flow:** PostgreSQL > API :3000 > Vite :5173 > browser  
**Source:** README.md; backend/src/app.module.ts; frontend/src/services/api.js

**Why:** The API needs a reachable PostgreSQL database and required environment settings.

**How:** AppModule reads DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD and DB_DATABASE; Vite uses VITE_API_BASE_URL or localhost:3000/api.

**Example:** Start PostgreSQL, then npm run start:dev in backend, then npm run dev in frontend.

**Remember:** TypeORM synchronize is false: missing tables are not created automatically.

---

## 7. Web and Android delivery
**Area:** FOUNDATIONS  
**Flow:** React source > Vite build > Web browser / WebView  
**Source:** frontend/src/main.jsx; frontend/capacitor.config.json

**Why:** The same React application targets the browser and Capacitor mobile shell.

**How:** main.jsx selects browser history routing on web and hash routing on native platforms.

**Example:** Build and sync the frontend before opening the Android project.

**Remember:** A phone must reach an API URL available from that device; localhost on the phone is not the laptop.

---

## 8. The six departments
**Area:** FOUNDATIONS  
**Flow:** CSE / IT / CIVIL / EEE / ECE / MECH > departments table  
**Source:** frontend/src/departments.js; backend/src/departments/department.entity.ts

**Why:** The frontend exposes six named departments while the database stores department rows.

**How:** Students refer to a department by department_id; registration can find or create one from a name.

**Example:** Choosing CSE on a student record links that student to the CSE row.

**Remember:** Department rows are data, not department-head accounts or separate workspaces.

---

## 9. React entry and providers
**Area:** FRONTEND  
**Flow:** index.html > React root > Google provider > Router > App  
**Source:** frontend/src/main.jsx

**Why:** The entry file mounts the app and supplies shared contexts.

**How:** GoogleOAuthProvider makes Google login available; RouterProvider tracks location; StrictMode enables development checks.

**Example:** The single wildcard route renders App, which chooses the visible workspace page.

**Remember:** Routing is mostly coordinated inside App rather than in many route components.

---

## 10. App as coordinator
**Area:** FRONTEND  
**Flow:** location + session + data > selected page  
**Source:** frontend/src/App.jsx

**Why:** App owns cross-page state such as user, fees, students, theme, and navigation.

**How:** It restores a token, loads summaries, computes permitted pages, and passes props to feature components.

**Example:** After a student edit, a refresh counter causes dependent lists to reload.

**Remember:** App is large; changes here can affect several screens, so trace its props and effects.

---

## 11. Route and sidebar model
**Area:** FRONTEND  
**Flow:** URL > allowedPages > sidebar > component  
**Source:** frontend/src/App.jsx; frontend/src/RegistryShell.jsx

**Why:** Navigation is driven by a page configuration and the signed-in role.

**How:** App flattens child pages, finds a matching path, and RegistryShell renders links and grouped navigation.

**Example:** Material Forum has Course Notes and PYQ child routes.

**Remember:** Hiding a link is presentation; the API must still reject forbidden requests.

---

## 12. Authentication page
**Area:** FRONTEND  
**Flow:** email + password > submit > feedback  
**Source:** frontend/src/AuthPage.jsx

**Why:** AuthPage presents login, registration, password reveal, theme, and Google entry.

**How:** Inputs are controlled by App state and callbacks; alert and status regions announce outcomes.

**Example:** Registration collects name, department, age, email, and password.

**Remember:** The password field is cleared after successful login; remember-me keeps email only.

---

## 13. Login feature carousel
**Area:** FRONTEND  
**Flow:** slides > timer > active card  
**Source:** frontend/src/LoginFeatures.jsx

**Why:** The sign-in screen illustrates portal features through a carousel.

**How:** It tracks the selected slide and playing state, and honors reduced-motion preferences.

**Example:** A user can pause the slideshow or choose a feature card.

**Remember:** The carousel is explanatory UI, not the source of student data.

---

## 14. University branding
**Area:** FRONTEND  
**Flow:** logo asset > auth header + workspace brand  
**Source:** frontend/src/AuthPage.jsx; frontend/src/RegistryShell.jsx; frontend/public

**Why:** Logo and imagery give the portal a consistent university identity.

**How:** The auth page has a UniversityLogo component; the shell also renders branded navigation.

**Example:** The hall-ticket PDF renderer uses its own server-side logo asset.

**Remember:** Frontend branding and server-generated PDF branding live in different files.

---

## 15. Shared workspace shell
**Area:** FRONTEND  
**Flow:** role + pages > sidebar + content + account controls  
**Source:** frontend/src/RegistryShell.jsx

**Why:** RegistryShell supplies the frame around signed-in pages.

**How:** It renders navigation, active page state, theme control, account menu, and logout.

**Example:** A student sees My profile where administrators see Student register.

**Remember:** Shell layout should be keyboard usable because it wraps every task.

---

## 16. Theme switch
**Area:** FRONTEND  
**Flow:** toggle > state > document theme  
**Source:** frontend/src/ThemeSwitch.jsx; frontend/src/App.jsx

**Why:** Theme state changes the app appearance across screens.

**How:** App applies a theme attribute and saves the preference locally; ThemeSwitch is the reusable control.

**Example:** Switching dark mode on login carries the preference into the workspace.

**Remember:** Theme state is local UI preference; it does not belong in PostgreSQL.

---

## 17. Dashboard landing
**Area:** FRONTEND  
**Flow:** dashboard API > metric cards > actions  
**Source:** frontend/src/WorkspaceHome.jsx; frontend/src/StudentDashboard.jsx

**Why:** The overview turns database aggregates into quick status and navigation.

**How:** The staff/admin path loads /dashboard/summary; the student dashboard loads /dashboard/me and hall-ticket status.

**Example:** Cards show student counts, fee amounts, results, materials, or next actions according to role.

**Remember:** Numbers are server aggregates and should be refreshed after writes.

---

## 18. Student register screen
**Area:** FRONTEND  
**Flow:** search > page request > table > editor  
**Source:** frontend/src/StudentRegister.jsx

**Why:** This screen handles student browsing and record editing.

**How:** It tracks search, page, response, draft, busy state, and revision; requests are canceled when obsolete.

**Example:** An admin can add a student; staff can edit permitted fields.

**Remember:** The role controls visible actions, while backend routes and service rules control authority.

---

## 19. Student search and pagination
**Area:** FRONTEND  
**Flow:** query + page > server filter > result page  
**Source:** frontend/src/StudentRegister.jsx; backend/src/students/students.service.ts

**Why:** Pagination avoids loading every record into one table.

**How:** The API returns data, page, limit, total, and totalPages; search matches names, email, registration number, and department.

**Example:** Searching a registration number requests filtered records from the server.

**Remember:** The server caps limit at 100 even if a caller asks for more.

---

## 20. Student editor and semester
**Area:** FRONTEND  
**Flow:** form > validated DTO > students row  
**Source:** frontend/src/StudentRegister.jsx; backend/src/students/dto/create-student.dto.ts

**Why:** The editor captures identity and academic profile fields.

**How:** The DTO validates name, email, department, age, optional CGPA, and currentSemester from 1 to 8.

**Example:** An admin changes a student's current semester after checking their record.

**Remember:** Changing currentSemester affects material access and which hall-ticket session is looked up.

---

## 21. Fee ledger screen
**Area:** FRONTEND  
**Flow:** fee filters > paged API > table  
**Source:** frontend/src/App.jsx

**Why:** The fee page shows pending and paid transactions with search and pagination.

**How:** App keeps page, page size, search, status filter, and response totals; admin-only controls create and update fees.

**Example:** A student sees their own fee rows and status.

**Remember:** Fee data is a ledger of records, not just one balance on the student row.

---

## 22. Fee creation calculator
**Area:** FRONTEND  
**Flow:** type + department / paper count > amount > POST  
**Source:** frontend/src/App.jsx

**Why:** The admin fee form calculates an amount before submission.

**How:** Tuition rates differ by department; exam fees use 225 per paper; the form also requires a valid due date.

**Example:** For three exam papers the UI computes 675.

**Remember:** The API receives description and amount; server validation still applies.

---

## 23. Results lookup screen
**Area:** FRONTEND  
**Flow:** registration number > lookup > marksheet  
**Source:** frontend/src/ResultsPanel.jsx

**Why:** ResultsPanel starts with a registration-number search and then reveals a record.

**How:** It manages request state, error feedback, focus, and the selected result.

**Example:** A student enters their own registration number to view released marks.

**Remember:** The server also checks ownership; knowing another number is insufficient.

---

## 24. Marksheet presentation
**Area:** FRONTEND  
**Flow:** marks + subject limits > total > grade display  
**Source:** frontend/src/ResultsPanel.jsx; frontend/src/resultGrades.js

**Why:** The marksheet groups marks by semester and displays computed outcomes.

**How:** It loads subjects and marks, presents internal and external components, and shows totals and grades.

**Example:** A displayed grade depends on the combined score, not only the external mark.

**Remember:** Rendering rules should agree with ResultsService calculations.

---

## 25. Publish Result workspace
**Area:** FRONTEND  
**Flow:** student list > mark editor > publish action  
**Source:** frontend/src/IssueResults.jsx

**Why:** The admin result workspace supports mark entry and publication.

**How:** It pages through students, loads status, imports internal mark context, saves marks, and sends publish requests.

**Example:** An admin corrects a score, then publishes that student's semester.

**Remember:** A correction returns that semester to draft on the server.

---

## 26. Material Forum selector
**Area:** FRONTEND  
**Flow:** department > semester > subject > materials  
**Source:** frontend/src/MaterialForum.jsx

**Why:** The material screen narrows content to a curriculum context.

**How:** Students use their own department and only semesters up to currentSemester; admins can choose department and semester.

**Example:** Selecting an IT semester-2 subject shows its related notes and papers.

**Remember:** The server repeats department and semester checks; UI filtering alone is insufficient.

---

## 27. Course Notes tab
**Area:** FRONTEND  
**Flow:** subject > note rows > read / download  
**Source:** frontend/src/MaterialForum.jsx

**Why:** Course Notes lists PDF materials tagged note.

**How:** Admins can upload, edit, or delete; readers fetch a protected file endpoint as a blob.

**Example:** A student opens an engineering physics note.

**Remember:** The database stores metadata and a file path; PDF bytes live in server uploads.

---

## 28. PYQ and model-paper tab
**Area:** FRONTEND  
**Flow:** subject > pyq / model > labeled picker  
**Source:** frontend/src/MaterialForum.jsx

**Why:** Past papers and model papers share a view but keep different material types.

**How:** paperLabel holds year or paper label; the UI offers read and download actions.

**Example:** A paper labeled Nov 2025 is distinguishable from a model paper.

**Remember:** The type is a constrained database value: note, pyq, or model.

---

## 29. Material upload form
**Area:** FRONTEND  
**Flow:** title + file > multipart request > record  
**Source:** frontend/src/MaterialForum.jsx; backend/src/materials/materials.controller.ts

**Why:** The form sends metadata and a PDF file together.

**How:** It builds FormData, posts or patches /materials, and reloads the list after save.

**Example:** An admin uploads a PDF for one subject.

**Remember:** The server checks subject existence and accepts only PDF MIME for material files.

---

## 30. Hallticket Forum screen
**Area:** FRONTEND  
**Flow:** admin setup / student status > ticket action  
**Source:** frontend/src/HallticketForum.jsx

**Why:** The same feature has distinct administrator and student views.

**How:** Admins work with sessions, students, preview, templates, and issue; students request their own status and file.

**Example:** A student downloads an issued ticket after the server's eligibility checks.

**Remember:** Admin preview and actual issuance are separate actions.

---

## 31. Loading, error, and empty states
**Area:** FRONTEND  
**Flow:** request > loading / ready / error / empty  
**Source:** frontend/src/App.jsx; frontend/src/MaterialForum.jsx

**Why:** The screens communicate what is happening during asynchronous work.

**How:** State flags prevent duplicate submissions and display status or alert messages.

**Example:** A failed materials request shows a retryable error rather than an empty list.

**Remember:** An empty list means no records only after a successful response.

---

## 32. Accessibility and keyboard flow
**Area:** FRONTEND  
**Flow:** focus + labels > usable controls  
**Source:** frontend/src/RegistryShell.jsx; frontend/src/App.jsx

**Why:** Semantic labels and focus handling make the portal easier to operate.

**How:** Forms use labels; table regions and page headings are named; route changes move focus.

**Example:** After closing a marksheet, focus returns toward the lookup control.

**Remember:** Test important flows with keyboard navigation as well as mouse clicks.

---

## 33. Client environment and API URL
**Area:** FRONTEND  
**Flow:** VITE_API_BASE_URL > Axios baseURL > /api  
**Source:** frontend/.env.example; frontend/src/services/api.js

**Why:** Client configuration selects which API the built app calls.

**How:** The default is http://localhost:3000/api; VITE_ values are bundled into frontend JavaScript.

**Example:** A deployed frontend needs the reachable HTTPS API base URL.

**Remember:** Never place database passwords or JWT signing secrets in VITE_ variables.

---

## 34. Nest bootstrap
**Area:** BACKEND  
**Flow:** create AppModule > /api > CORS > validation > listen  
**Source:** backend/src/main.ts

**Why:** main.ts initializes cross-cutting HTTP behavior.

**How:** It adds the /api prefix, restricts browser origins, transforms and validates DTO bodies, and listens on PORT or 3000.

**Example:** The students controller path becomes /api/students.

**Remember:** CORS controls browsers; it is not a substitute for authentication.

---

## 35. AppModule and database wiring
**Area:** BACKEND  
**Flow:** ConfigModule > TypeORM > feature modules  
**Source:** backend/src/app.module.ts

**Why:** AppModule assembles all backend dependencies.

**How:** TypeORM connects to PostgreSQL and registers User, Student, Department, and FeeTransaction entities; other modules use SQL queries.

**Example:** AuthModule and HallticketModule share the same database connection.

**Remember:** synchronize:false means schema changes require deliberate SQL migration work.

---

## 36. Email registration transaction
**Area:** BACKEND  
**Flow:** register DTO > department > user + student > commit  
**Source:** backend/src/auth/auth.service.ts

**Why:** Email registration creates both an account and a linked student profile.

**How:** A database transaction prevents a half-created account if profile creation fails.

**Example:** The user gets student role and CGPA starts at zero.

**Remember:** Registration does not accept an admin role supplied by the browser.

---

## 37. Password login and JWT
**Area:** BACKEND  
**Flow:** email + password > bcrypt compare > JWT  
**Source:** backend/src/auth/auth.service.ts; backend/src/auth/jwt.strategy.ts

**Why:** A valid password produces a signed access token.

**How:** The token contains subject ID, email, and role; later requests use the Bearer header.

**Example:** The frontend stores accessToken and calls /auth/me on restart.

**Remember:** A JWT identifies the account; services still check record ownership.

---

## 38. Google sign-in
**Area:** BACKEND  
**Flow:** Google credential > audience check > user > JWT  
**Source:** backend/src/auth/auth.service.ts

**Why:** Google sign-in verifies a Google-issued ID token on the server.

**How:** The API checks client ID audience and verified email, then finds or creates a student-role user.

**Example:** A new Google user may have no linked student profile until matched or created.

**Remember:** A Google button in the UI does not itself create a complete student record.

---

## 39. Admin startup account
**Area:** BACKEND  
**Flow:** ADMIN_EMAIL + ADMIN_PASSWORD > hash > admin row  
**Source:** backend/src/auth/auth.service.ts

**Why:** The current AuthService seeds or refreshes an initial admin when the module starts.

**How:** It requires both environment values and stores a bcrypt password hash.

**Example:** Changing ADMIN_PASSWORD and restarting refreshes the configured admin credentials.

**Remember:** Startup can fail if these variables are absent; protect the .env file.

---

## 40. JWT and role guards
**Area:** BACKEND  
**Flow:** Bearer token > identity > allowed roles  
**Source:** backend/src/common/guards/jwt-auth.guard.ts; backend/src/common/guards/roles.guard.ts

**Why:** The guards enforce route-level access before the service runs.

**How:** JwtAuthGuard validates the token; RolesGuard reads @Roles metadata and compares request.user.role.

**Example:** Only admin reaches POST /results/publish.

**Remember:** A route without @Roles may still rely on the JWT guard and service scoping.

---

## 41. Students service
**Area:** BACKEND  
**Flow:** list / get / create / update / delete > Student  
**Source:** backend/src/students/students.service.ts

**Why:** Student business logic includes search, links, permissions, and safe responses.

**How:** Student users get a query scoped to their user ID; admin and staff can browse records.

**Example:** An admin creates a profile and the service links an existing unlinked account by email.

**Remember:** The response omits password hashes and returns public student fields.

---

## 42. Student ownership and linking
**Area:** BACKEND  
**Flow:** login user > user_id link > own profile  
**Source:** backend/src/students/students.service.ts

**Why:** Account and student are related but distinct records.

**How:** On listing, a student account can claim an unlinked matching-email profile; the one-to-one relation then scopes reads.

**Example:** A student who signed in with Google may link to an existing matching student record.

**Remember:** Email matching is sensitive: verify identity and account lifecycle assumptions before broadening it.

---

## 43. Student deletion rule
**Area:** BACKEND  
**Flow:** delete request > fee count > reject / remove  
**Source:** backend/src/students/students.service.ts; backend/src/fees/fee-transaction.entity.ts

**Why:** Student deletion is blocked when fee history exists.

**How:** The service counts related fee transactions and raises a conflict instead of removing financial history.

**Example:** A student with a paid fee cannot be deleted through this route.

**Remember:** The database also restricts deleting a student referenced by fee_transactions.

---

## 44. Fees service
**Area:** BACKEND  
**Flow:** student + amount + due date > pending fee  
**Source:** backend/src/fees/fees.service.ts

**Why:** The fees service owns fee listing, creation, totals, and status updates.

**How:** Admin sees all rows; student requests are scoped to their linked profile; creation validates the student.

**Example:** A newly created fee begins PENDING and later becomes PAID.

**Remember:** No public payment gateway is implemented by this status change.

---

## 45. Result lookup and imported history
**Area:** BACKEND  
**Flow:** registration no. > modern marks + imported marks > result  
**Source:** backend/src/results/results.service.ts

**Why:** Lookup joins the current semester_marks model with historical imported student_marks.

**How:** For students it adds user_id to the lookup query; imported rows can fill gaps in released semesters.

**Example:** An old marksheet can remain visible while new results use publication flags.

**Remember:** The imported table is a separate legacy source; do not merge it blindly into semester_marks.

---

## 46. Subject catalogue
**Area:** BACKEND  
**Flow:** department + semester > subjects > marks  
**Source:** backend/src/results/results.service.ts; backend/sql/semester-results.sql

**Why:** Subjects define code, name, semester, department, and mark maxima.

**How:** Admins can create or configure catalogue entries; materials and timetables refer to subject IDs.

**Example:** An IT semester-1 subject is reused by notes and result entry.

**Remember:** Changing a subject can affect marks, materials, and hall-ticket schedules.

---

## 47. Mark entry and validation
**Area:** BACKEND  
**Flow:** student + subject + marks > checks > upsert  
**Source:** backend/src/results/results.service.ts

**Why:** Only admins save current-system marks.

**How:** The service checks student and subject departments, caps internal at 40 and external at 80, and upserts one student-subject row.

**Example:** Saving an amended score makes that student's whole semester draft again.

**Remember:** The published value must represent a coherent semester, not a single isolated edit.

---

## 48. Result publication and CGPA
**Area:** BACKEND  
**Flow:** draft marks > publish > visible result + CGPA  
**Source:** backend/src/results/results.service.ts

**Why:** Publishing flips entered marks for one student and semester to released.

**How:** The service records published_at and recalculates CGPA from all published current-system marks.

**Example:** One semester with no entered marks cannot be published.

**Remember:** Imported marks are visible separately; the CGPA update shown here uses semester_marks.

---

## 49. Grades and conduct labels
**Area:** BACKEND  
**Flow:** internal + external x .75 > percent > label  
**Source:** backend/src/results/results.service.ts

**Why:** ResultsService calculates a 100-point total from 40 internal and 80 external points.

**How:** Letter grades use score bands; conductFor gives a separate description from unrounded percentage.

**Example:** Internal 30 plus external 80 x .75 yields 90, grade O and distinction label.

**Remember:** A client display must not silently use a different formula.

---

## 50. Materials service and access
**Area:** BACKEND  
**Flow:** subject request > scope check > metadata / file  
**Source:** backend/src/materials/materials.service.ts

**Why:** Material endpoints serve subject-bound files only to allowed users.

**How:** Student requests derive department and semester from their linked profile; admin writes metadata and disk paths.

**Example:** A student cannot request a future-semester subject by changing a URL parameter.

**Remember:** The protected file endpoint repeats the access check.

---

## 51. File storage boundary
**Area:** BACKEND  
**Flow:** multipart file > MIME filter > uploads path  
**Source:** backend/src/common/storage/file-storage.ts

**Why:** Uploaded file bytes live on disk while PostgreSQL stores paths and metadata.

**How:** Multer selects a subdirectory and random filename; filters restrict materials to PDFs and templates to JPEG/PNG.

**Example:** A note row's file_path points to its saved PDF.

**Remember:** Database backups alone do not include uploaded files; back up both together.

---

## 52. Hall-ticket sessions
**Area:** BACKEND  
**Flow:** department + semester + name > exam_sessions  
**Source:** backend/src/hallticket/hallticket.service.ts; backend/sql/material-hallticket-forum.sql

**Why:** A session groups a hall-ticket run for one department and semester.

**How:** Admins create sessions and select eligible student records; the service looks up matching schedules.

**Example:** An admin creates a CSE semester-4 November session.

**Remember:** A session is not the exam timetable itself; scheduled subject dates come from the timetable join.

---

## 53. Hall-ticket preview and issue
**Area:** BACKEND  
**Flow:** session + student + timetable > PDF > ticket row  
**Source:** backend/src/hallticket/hallticket.service.ts

**Why:** Preview renders a PDF without recording an issued ticket; issue saves one.

**How:** Issue requires a registration number and timetable entries, renders the PDF, writes disk bytes, and upserts hall_tickets.

**Example:** Reissuing updates the student-session ticket and removes the old file when possible.

**Remember:** A preview is not proof that a ticket was issued.

---

## 54. Hall-ticket student gates
**Area:** BACKEND  
**Flow:** profile > registration > tuition > exam fee > prior result > ticket  
**Source:** backend/src/hallticket/hallticket.service.ts

**Why:** The student's my-ticket endpoint returns a status for each prerequisite.

**How:** It checks pending fees by description keywords and prior-semester published results, then finds the current session and issued row.

**Example:** A semester-2 student with unpublished semester-1 results receives results-pending.

**Remember:** No matching fee row counts as cleared under the current keyword rule; that may need policy review.

---

## 55. PDF rendering and logo
**Area:** BACKEND  
**Flow:** ticket data + logo + template > PDF bytes  
**Source:** backend/src/hallticket/hallticket-pdf.ts; backend/src/hallticket/assets

**Why:** The server renders A4 hall tickets from student, session, and subject data.

**How:** PDFKit draws the page and loads its bundled logo asset; an optional uploaded image can serve as background.

**Example:** A changed frontend logo does not automatically change the PDF logo file.

**Remember:** Check the actual generated PDF when changing templates or official branding.

---

## 56. Dashboard aggregation
**Area:** BACKEND  
**Flow:** students + fees + results + tickets > summary  
**Source:** backend/src/dashboard/dashboard.service.ts

**Why:** The dashboard service combines counts, money, upcoming dues, release status, and recent activity.

**How:** Admin receives more financial and issue data; staff receives a narrower base; students use a linked-profile endpoint.

**Example:** Due-soon uses seven days and campus date in Asia/Kolkata.

**Remember:** Missing optional SQL tables yield null sections rather than a fabricated count.

---

## 57. Database relationship map
**Area:** DATABASE  
**Flow:** users 1:1 students > departments; students 1:N fees / marks / tickets  
**Source:** backend/src/**/*.entity.ts; backend/sql/*.sql

**Why:** The core graph explains how a student record connects to identity and academic work.

**How:** students.user_id is optional; students.department_id is required; fees and marks refer to student IDs.

**Example:** A student without user_id may exist in admin records but cannot log in as that profile yet.

**Remember:** Foreign keys protect relationships; some legacy imported data uses registration number instead.

---

## 58. users and departments
**Area:** DATABASE  
**Flow:** users.id > students.user_id; departments.id > students.department_id  
**Source:** backend/src/users/user.entity.ts; backend/src/departments/department.entity.ts

**Why:** users stores account identity and role; departments stores normalized names.

**How:** users.email is unique; password_hash is excluded from default selections; department names are unique.

**Example:** A registered account has role student and a profile link.

**Remember:** A department is an academic classification, not a permission grant.

---

## 59. students table
**Area:** DATABASE  
**Flow:** id + identity + department + user + semester  
**Source:** backend/src/students/student.entity.ts

**Why:** students is the main academic profile table.

**How:** It stores name, email, registration_number, age, CGPA, current_semester, user_id, and department_id.

**Example:** An admin changes current_semester to 2 for a promoted student.

**Remember:** Registration number is distinct from row ID and is used by result lookup.

---

## 60. Registration-number allocation
**Area:** DATABASE  
**Flow:** insert student > trigger + counter > unique number  
**Source:** backend/sql/auto-student-registration-number.sql; backend/sql/student-registration-number.sql

**Why:** A trigger can assign a number when a student row lacks one.

**How:** The singleton counter serializes allocation and retains the highest number even after deletion.

**Example:** A new student without a manually supplied number receives the next allocated value.

**Remember:** This behavior depends on applying the SQL script to the actual database; source presence alone is not deployment.

---

## 61. fee_transactions table
**Area:** DATABASE  
**Flow:** student_id > amount + due + status  
**Source:** backend/src/fees/fee-transaction.entity.ts

**Why:** Each fee is an independent ledger row attached to a student.

**How:** The row has description, numeric amount, due_date, PENDING or PAID, paid_at, and created_at.

**Example:** A student can have separate tuition and exam fee rows.

**Remember:** The student foreign key uses delete restriction to preserve fee history.

---

## 62. subjects table
**Area:** DATABASE  
**Flow:** department + semester + code > subject ID  
**Source:** backend/sql/semester-results.sql

**Why:** The subject catalogue anchors materials, marks, and exam schedules.

**How:** Its columns include name, code, semester, department_id, max_internal, and max_semester.

**Example:** A subject code is unique across the catalogue.

**Remember:** A SQL script adjusts legacy rows and constraints; inspect existing data before rerunning migrations.

---

## 63. semester_marks table
**Area:** DATABASE  
**Flow:** student_id + subject_id > internal + external + published  
**Source:** backend/sql/semester-results.sql

**Why:** Modern result rows hold two mark components and publication state.

**How:** The pair student_id and subject_id is unique; published_at records release time.

**Example:** Correcting a mark resets published=false before saving the new value.

**Remember:** A table row is not automatically visible to students until published.

---

## 64. student_marks imported history
**Area:** DATABASE  
**Flow:** reg_no + sem_no + course_code > historical score  
**Source:** backend/sql/imported-internal-marks.sql; backend/src/results/results.service.ts

**Why:** This older table retains imported marksheets keyed by registration number.

**How:** ResultsService reads it alongside modern marks and treats it as released historical data.

**Example:** An imported score can appear even without a matching modern semester_marks row.

**Remember:** It is not the same schema as current mark entry; preserve it during migrations.

---

## 65. course_materials table
**Area:** DATABASE  
**Flow:** subject_id + type + title > file_path  
**Source:** backend/sql/material-hallticket-forum.sql

**Why:** One table stores notes, past papers, and model papers.

**How:** material_type is constrained; uploaded_by points to users; file_path and original_filename connect metadata to disk.

**Example:** A note and a model paper can both belong to the same subject.

**Remember:** Deleting a subject cascades its material metadata; file cleanup needs application handling.

---

## 66. Exam sessions and schedule
**Area:** DATABASE  
**Flow:** exam_sessions > timetable join > scheduled subjects  
**Source:** backend/sql/material-hallticket-forum.sql; backend/src/hallticket/hallticket.service.ts

**Why:** The session row names an exam run; schedule data supplies subject dates and times.

**How:** exam_session_subjects is declared in SQL, while the current service reads exam_timetable through SCHEDULE_JOIN.

**Example:** The PDF prints the schedule returned for the session's department and semester.

**Remember:** This schema-to-service difference must be checked against the live database before a fresh setup.

---

## 67. Templates and issued tickets
**Area:** DATABASE  
**Flow:** template > render > hall_tickets + PDF file  
**Source:** backend/sql/material-hallticket-forum.sql

**Why:** Template rows record uploaded backgrounds; ticket rows record issued PDFs.

**How:** hall_tickets is unique by student and exam session and stores path, official flag, issuer, and issue time.

**Example:** Reissuing replaces the referenced path for that student-session pair.

**Remember:** A metadata row is useful only while its disk file remains available.

---

## 68. Migration and backup discipline
**Area:** DATABASE  
**Flow:** backup > inspect SQL > apply once > verify  
**Source:** backend/src/app.module.ts; backend/sql

**Why:** Schema synchronization is off; SQL files must be applied deliberately.

**How:** Take a database backup, review dependencies, run scripts in order, and verify resulting columns, constraints, and row counts.

**Example:** A new hall-ticket table depends on students, users, departments, and subjects already existing.

**Remember:** The repo does not contain a guaranteed complete fresh-install schema for every live table.

---

## 69. What exists versus planned
**Area:** DATABASE  
**Flow:** current roles + tables > proposed modules  
**Source:** backend/src/users/user.entity.ts; backend/src/app.module.ts

**Why:** The current design is a solid starting point, with clearly bounded missing features.

**How:** There is no attendance module or attendance table in the inspected source; no six-head role hierarchy is registered.

**Example:** A future attendance design would need sessions, per-student records, permissions, API, and UI.

**Remember:** Document proposed work separately so a viva answer does not claim it is already built.

---

## 70. Complete student journey
**Area:** DATABASE  
**Flow:** register > profile > fee > material > result > hall ticket  
**Source:** frontend/src/App.jsx; backend/src/auth/auth.service.ts; backend/src/results/results.service.ts

**Why:** A student's experience crosses nearly every module.

**How:** Registration links identity; admins manage semester and fees; materials follow department/semester; results are published; hall-ticket access checks prerequisites.

**Example:** Trace one sample student through these states to explain the full system.

**Remember:** Each stage has a separate source of truth: account, profile, ledger, marks, session, and file.

---
