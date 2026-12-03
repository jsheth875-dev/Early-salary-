"""Check the email (SMTP) settings used for admin / employer OTP and support emails.

Run from the backend folder:   python check_email.py you@example.com
It reads backend/.env, sends one test email and prints the exact reason if it fails.
Nothing else is changed. Passwords are never printed."""
import os
import smtplib
import sys
from email.message import EmailMessage

try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except Exception:
    pass

to = sys.argv[1] if len(sys.argv) > 1 else ""
if "@" not in to:
    print("Usage: python check_email.py you@example.com")
    sys.exit(1)

host = os.environ.get("SMTP_HOST", "").strip()
port = int(os.environ.get("SMTP_PORT", "587") or 587)
user = os.environ.get("SMTP_USERNAME", "").strip()
pwd = os.environ.get("SMTP_PASSWORD", "")
if "gmail" in host.lower():
    pwd = pwd.replace(" ", "")
sender = (os.environ.get("SMTP_FROM_EMAIL", "") or user).strip()
tls = os.environ.get("SMTP_USE_TLS", "true").lower() not in {"0", "false", "no"}

print("SMTP_HOST      :", host or "(missing)")
print("SMTP_PORT      :", port)
print("SMTP_USERNAME  :", user or "(missing)")
print("SMTP_PASSWORD  :", "set (%d characters)" % len(pwd) if pwd else "(missing)")
print("From           :", sender or "(missing)")
print("ENV            :", os.environ.get("ENV", "(not set)"))
if not host or not sender:
    print("\nNOT SENT: set SMTP_HOST and SMTP_USERNAME (or SMTP_FROM_EMAIL) in backend/.env, then restart the backend.")
    sys.exit(1)

msg = EmailMessage()
msg["Subject"] = "Advance Money email test"
msg["From"] = "Advance Money <%s>" % sender
msg["To"] = to
msg.set_content("This is a test from check_email.py. Email OTP for admin and employer will work.")
try:
    smtp = smtplib.SMTP_SSL(host, port, timeout=20) if port == 465 else smtplib.SMTP(host, port, timeout=20)
    with smtp:
        if port != 465 and tls:
            smtp.starttls()
        if user and pwd:
            smtp.login(user, pwd)
        smtp.send_message(msg)
    print("\nSENT. Check the inbox (and spam) of", to)
except smtplib.SMTPAuthenticationError as e:
    print("\nNOT SENT: the server refused the username / password.", e)
    if "gmail" in host.lower():
        print("Gmail needs an App Password (Google account > Security > 2-Step Verification > App passwords),")
        print("not your normal Gmail password. Put the 16 letters in SMTP_PASSWORD.")
except Exception as e:
    print("\nNOT SENT:", type(e).__name__, e)
    print("Check SMTP_HOST / SMTP_PORT (587 with SMTP_USE_TLS=true, or 465) and that your network allows it.")
