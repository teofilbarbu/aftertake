# Contributing to Aftertake

A useful first contribution is a recording test. Start with the [local setup](README.md#start-locally), use a demo and wear headphones. Select an input, record eight bars and listen to the result both solo and against the original.

## Report a problem

Search [existing issues](https://github.com/teofilbarbu/aftertake/issues) first. Include the operating system, browser or WebView, device and audio interface model if relevant, selected channel mode, steps, expected result and actual result. For timing issues, note whether the offset is constant or grows over time.

Use fictional accounts and synthetic test audio. Leave out personal email addresses, private messages, password reset links, contact details, account identifiers, hardware serial numbers, databases, recordings and copyright evidence. Public issues are visible to everyone.

For a security flaw, use [private vulnerability reporting](https://github.com/teofilbarbu/aftertake/security/advisories/new). For an issue with music on a hosted instance, use its in-app report flow or contact that instance's operator. The code repository cannot remove content from independent installations.

## Propose a change

1. Fork the repository, create a branch and keep the change focused.
2. Run `pnpm install --frozen-lockfile`, `pnpm test` and `pnpm build` with the versions listed in the [README](README.md). For changes to native integration, run `pnpm mobile:sync` and review the resulting diff.
3. Add a regression test where possible. For changes to upload limits, permissions or playback, cover rejected operations as well as successful ones. See the [test matrix](docs/TESTING.md).
4. Describe the change in the pull request. List what you tested on real hardware, what you simulated and anything still unverified.

Only contribute material you have the right to share under the [MIT license](LICENSE). Keep third-party notices intact.
