# SafeClick

SafeClick is a small full stack scam-awareness website and an optional Chrome extension. It combines readable rule signals with a simple supervised text model.

## Start the website and backend

Requires Node.js 18 or newer. From this folder, run:

```powershell
node server.js
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) and leave the terminal window open while using the extension. The server listens on this computer only by default.

To view all voluntarily shared reports, open [http://127.0.0.1:3000/reports](http://127.0.0.1:3000/reports). The inbox includes both website and extension submissions. The same records are stored in `data/feedback.jsonl`.

## Load the Chrome extension

1. Start the server using the command above.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select this `safeclick` project folder (the folder containing `manifest.json`).
4. Open the SafeClick extension from the toolbar and choose **Turn on monitoring**.
5. Review Chrome’s all-sites permission prompt. Monitoring stays off unless you turn it on.

While enabled, the extension checks visible page text on sites you visit. It skips SafeClick's own local website, does not scan form fields or open links, and does not send page text during automatic scans. It shows a warning badge for higher rule scores or strong model matches. Chrome prevents extensions from reading some protected pages.

## Learning model

- Algorithm: multinomial Naive Bayes, implemented with built-in JavaScript; no model service or ML package is required.
- Public baseline: UCI SMS Spam Collection, 5,574 labeled historical SMS examples. The dataset is licensed CC BY 4.0; attribution is in `data/uci/ATTRIBUTION.md`.
- Evaluation: fixed 80/20 holdout on that same public corpus. The app shows accuracy, precision, recall, and F1 for this limited evaluation. These numbers do not measure performance on modern scams or whole websites.
- Learning from users: a scan is never added to training automatically. After a user chooses **Likely scam** or **Legitimate**, SafeClick previews the page text and asks for explicit consent. Only then does the backend store the text and label in `data/feedback.jsonl` and retrain the model.
- Each shared label retrains the model. Feedback adjusts weights for words in the public baseline vocabulary; new words are not added to the shared model vocabulary.
- To remove all contributed examples from this local backend, stop the server, delete `data/feedback.jsonl` if it exists, then restart the server.

The score is only a text-pattern indicator. The public baseline is historical SMS spam research data, not a live threat feed. It can misclassify messages and is not a verdict that a page is safe or unsafe.

## Backend routes

- `GET /api/health` — server status
- `GET /api/model` — trained model snapshot for the extension
- `GET /api/reports` — locally stored, user-submitted reports
- `POST /api/analyze` — rule and ML indicators for pasted text
- `POST /api/feedback` — saves and learns from a user-labeled sample; requires `consent: true`

The feedback endpoint is designed for this local prototype. Add authentication, abuse controls, and a retention policy before exposing it on a public server.
