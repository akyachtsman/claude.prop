# Deep review

A code review of this repository through the Claude API, started by hand from the Actions tab
(`.github/workflows/deep-review.yml`). It only reads the public source and only reports.

- **Stages:** `trial` (three small files, one question) and `full` (`questions.mjs`). `only` runs chosen questions.
  `p1` to `p4` each read a few files instead of the whole app and run one at a time, only by name.
- **Limit:** `count.mjs` holds the total limit and the last day. Each request's worst case is saved to the count
  before it is sent and replaced by the real cost after. The count is one encrypted file on the branch
  `review-count`; it outlives failed, cancelled and repeated runs. No readable count, no request.
  Only the API key that started the count can read it.
  Never delete or edit that branch while the review is in use.
- **Reports:** sealed to `public-key.pem` and kept as a 7-day artifact. The private key is not in this repository.
  `node open.mjs <private key file> <report.sealed.json>` opens one.
- **Logs:** progress only. This repository is public, so never print an answer, an amount or an error text.
- **Tests:** `tests/deep-review.test.mjs`, with a stand-in for the API and for GitHub.
