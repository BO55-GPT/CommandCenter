# Contributing

Use a clean Python 3.12 environment on Windows. Install requirements.txt and run python -m unittest -v test_center. For the two-browser check, install Node, Playwright and Edge and run python qa.py on a trusted LAN. That test briefly opens port 18765 and writes local screenshots to .qa. Never commit those files.

Submit a focused change with reproduction steps and test results. Preserve missing readings as missing, keep access checks server-side, and include only scrubbed screenshots. See SECURITY.md for sensitive issues.
