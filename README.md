# DesignSpace

DesignSpace is a responsive interior design and room customization platform. React and Tailwind CSS power the interface, FastAPI serves the API, SQLAlchemy supports MySQL and SQLite, and Babylon.js renders the room preview. The top navigation links to Home, the gallery, planner, standalone 3D preview, furniture and consultations. The About section is on Home. Signed-in users also see My studio, and administrators see Admin.

## Run locally

Use Python 3.10+ and Node.js 20.19+ or 22.12+ for development. On Windows, double-click `Start-DesignSpace.cmd` after installing the dependencies below. One local server hosts the built site and API on ports 5173 and 8000. Keep its window open and visit http://127.0.0.1:5173. Run `npm.cmd run build` in `frontend` to refresh the built site after edits. Close the launcher before using the two development terminals below.

For a first-time setup or to start the services individually, open two terminals at this project root.

Backend in PowerShell:

    cd backend
    python -m venv .venv
    .venv\Scripts\python.exe -m pip install -r requirements.txt
    .venv\Scripts\python.exe -m uvicorn app.main:app --reload

Frontend in a second terminal:

    cd frontend
    npm install
    npm run dev

Open http://127.0.0.1:5173. The API documentation is at http://127.0.0.1:8000/docs. Vite proxies API calls and locally stored uploads so the browser can use a single origin. On macOS or Linux, replace the Windows Python executable path with `.venv/bin/python`.

A fresh local SQLite database automatically loads the sample catalog. The included consultation profiles and furniture prices are sample data. No accounts are preconfigured.

## MySQL and administrator access

1. Run `database/interior_design.sql` on MySQL 8. Create a dedicated MySQL account with access to the `interior_design` database.
2. Copy `backend/.env.example` to `backend/.env`. Set `DATABASE_URL` and a unique random `JWT_SECRET` of at least 32 characters. You can generate one with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. URL-encode special characters in the database credentials.
3. To load the sample data into MySQL, run `python -m app.database.seed` from `backend` with the virtual environment Python.
4. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` before starting the API to create the first admin account. Use a dedicated email address and a strong password of at least 10 characters. The account is created on startup. You can remove the bootstrap password from `.env` once the account exists. Public registration creates regular accounts. Admins can change other users' roles from the dashboard.
5. To store uploaded catalog images in Cloudinary, set `CLOUDINARY_URL`. With no Cloudinary credentials, the API re-encodes images to WebP and serves them from `backend/uploads`. Images may also be supplied as HTTPS URLs in the admin editor.

## Use the platform

- Browse gallery categories, filter by style, search by text, open a design and save favourites after signing in.
- Set the room type, dimensions, wall colour and flooring in the planner. Add an item from the planner or the furniture collection. Drag a piece on the floor plan or use the placement controls to move, rotate or remove it. Furniture footprints must stay within the room and cannot overlap.
- Switch to 3D to orbit and zoom. The preview uses procedural furniture geometry and renders the same saved dimensions, finishes and placements as the floor plan. It requires WebGL 2.
- Save a room, then open or delete it in My studio. The last draft is available for the current browser tab. The database stores saved rooms for access after signing in again.
- Choose a designer, date and available time in IST to request a consultation. View the status or cancel from My studio. Admins can confirm, complete or cancel a request.
- Admins can add, edit and remove design and furniture entries, manage designer profiles, change user roles, and view recent activity.
- To give a furniture item its own appearance in the planner, attach a static GLB in the catalog editor and enter its width, depth and height in metres. Use an embedded GLB up to 15 MB with PNG or JPEG textures. Select the built-in template explicitly for items that use a shared shape. Saved rooms keep the model and dimensions used when the item was placed.

## Production build

Run `npm run build` in `frontend`. Serve `frontend/dist` with an SPA fallback to `index.html`, and reverse proxy `/api` and, for local image storage, `/uploads` to the FastAPI process. Set `WEB_ORIGINS` to the HTTPS frontend origin, set `COOKIE_SECURE=true`, and retain persistent storage for the database and locally uploaded images. Catalog and booking dates are managed through the application.

The included interior photography was generated for this project. The furniture catalog images are renders of the furniture models.
