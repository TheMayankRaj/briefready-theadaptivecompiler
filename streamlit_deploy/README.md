# Deploy BriefReady on Streamlit Community Cloud

This folder contains a self-contained Python/Streamlit version of BriefReady so you can deploy it directly to Streamlit Community Cloud without affecting the Node.js web preview running at the repository root.

## Deploy steps

1. Push this repository to GitHub (make sure `streamlit_deploy/` is included).
2. Go to [share.streamlit.io](https://share.streamlit.io/) and click **Create app**.
3. Select your repository, branch `main`, and set **Main file path** to:
   ```
   streamlit_deploy/streamlit_app.py
   ```
4. Under **Advanced settings**, choose Python 3.12 or 3.13. (Optional: copy settings from `streamlit_deploy/.streamlit/secrets.toml.example` into **Secrets**.)
5. Click **Deploy**.

Streamlit automatically installs `streamlit_deploy/requirements.txt` and applies `streamlit_deploy/.streamlit/config.toml`.

## Run locally

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r streamlit_deploy/requirements.txt
streamlit run streamlit_deploy/streamlit_app.py
```

## Notes

- Projects are stored per browser session. Export important briefs as **PDF** or **DOCX** before closing or refreshing your session.
- Supports `.txt`, `.pdf`, and `.docx` uploads (up to 15 MB per file).
- Runs with the deterministic **Local rules** engine out of the box—no API key required.
