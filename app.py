import time
import requests
import feedparser
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

# Simple in-memory cache for release notes
CACHE_DURATION = 300  # 5 minutes
cache = {
    "data": None,
    "last_fetched": 0
}

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

def fetch_and_parse_feed(force=False):
    now = time.time()
    if not force and cache["data"] is not None and (now - cache["last_fetched"]) < CACHE_DURATION:
        return cache["data"], "cache"

    try:
        headers = {
            "User-Agent": "BigQueryReleasePulse/1.0 (Flask Web Application)"
        }
        # Fetch with 10 seconds timeout
        response = requests.get(FEED_URL, headers=headers, timeout=10)
        response.raise_for_status()
        
        feed = feedparser.parse(response.content)
        
        entries = []
        for entry in feed.entries:
            # GCP feed uses 'summary' or 'content' for the HTML body
            content_html = ""
            if "content" in entry:
                content_html = entry.content[0].value
            elif "summary" in entry:
                content_html = entry.summary
                
            entries.append({
                "id": entry.get("id", ""),
                "title": entry.get("title", "Unknown Date"),
                "link": entry.get("link", FEED_URL),
                "updated": entry.get("updated", ""),
                "content": content_html
            })
            
        cache["data"] = entries
        cache["last_fetched"] = now
        return entries, "fresh"
        
    except requests.exceptions.RequestException as e:
        print(f"Error fetching feed: {e}")
        # If fetch fails, return cached data if available
        if cache["data"] is not None:
            return cache["data"], "fallback"
        raise e

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/api/release-notes")
def get_release_notes():
    force_refresh = request.args.get("force", "false").lower() == "true"
    try:
        entries, source = fetch_and_parse_feed(force=force_refresh)
        return jsonify({
            "success": True,
            "source": source,
            "last_updated": time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(cache["last_fetched"])),
            "entries": entries
        })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e),
            "message": "Failed to fetch BigQuery release notes."
        }), 500

if __name__ == "__main__":
    app.run(debug=True, port=5000)
