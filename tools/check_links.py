"""Check every URL found in nodes.js.

Usage:  python3 tools/check_links.py nodes.js
Prints one line per URL: OK, REDIRECT (with the final URL) or DEAD.
"""
import re
import sys
import urllib.request
import urllib.error

# Some sites refuse requests that do not look like a browser.
HEADERS = {"User-Agent": "Mozilla/5.0 (link checker)"}
TIMEOUT = 15  # seconds


def find_urls(path):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    # A URL starts with http:// or https:// and stops at a quote or a space.
    urls = re.findall(r'https?://[^"\'\s]+', text)
    # Remove duplicates but keep the original order.
    unique = []
    for url in urls:
        if url not in unique:
            unique.append(url)
    return unique


def check(url):
    request = urllib.request.Request(url, headers=HEADERS)
    try:
        response = urllib.request.urlopen(request, timeout=TIMEOUT)
    except urllib.error.HTTPError as e:
        return "DEAD", "HTTP " + str(e.code)
    except urllib.error.URLError as e:
        # Network-level error: show the real reason (DNS, timeout, SSL...).
        return "ERROR", str(e.reason)
    except Exception as e:
        return "ERROR", type(e).__name__ + ": " + str(e)
    final_url = response.geturl()
    if final_url.rstrip("/") != url.rstrip("/"):
        return "REDIRECT", final_url
    return "OK", "HTTP " + str(response.status)


def main():
    path = sys.argv[1]
    urls = find_urls(path)
    print(len(urls), "URLs found")
    for url in urls:
        status, detail = check(url)
        print(status.ljust(9), url, "->", detail)


main()
