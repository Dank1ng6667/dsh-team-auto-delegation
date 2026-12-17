# Releasing

Maintainer notes for `dsh-team-auto-delegation`.

## Before tagging

1. Update `version` in `package.json` and add a matching entry to `CHANGELOG.md` using SemVer.
2. Keep `engines.dsh` aligned with versions actually tested. Recheck DSH's prerelease API before widening the range.
3. Run the package tests on supported Node versions:

   ```sh
   npm test
   npm pack --dry-run
   ```

4. Inspect the dry-run file list. `index.js`, `lib/`, `cordis.patch.yml`, locale files, and display resources must be present; development-only files and local release artifacts should not be included in the tarball.
5. Smoke-test the candidate tarball in a disposable DSH profile. Confirm that DSH recognizes `dsh.bundle.patch`, loads the plugin, and still exposes the core conversation UI. A local or test-only uninstall should remove the candidate without touching other profile entries.

## GitHub Release

1. Commit the release and tag it with a clear version tag such as `v0.1.0` (or a newer SemVer tag).
2. Build the tarball with `npm pack`. Attach the generated `.tgz` to the matching GitHub Release.
3. Verify the release URL in both READMEs resolves to that asset and that the SHA-512 integrity recorded in the registry/package is unchanged. For newer releases, update the install commands to the new tag.
4. If an npm release is desired, configure npm authentication separately and publish only after verifying the tarball. No npm token is stored in this repository. The GitHub Release tarball is a supported installation path without npm publication.

## Community storefronts

DSH core reads either a directly configured plugin index or an index hosted on any HTTPS static host. This repository does not claim an official central submission endpoint.

For the community `dshmarket` application, listings come from the separate [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) repository:

1. Create a public repository that has been public for at least one day, contains real usable code, declares `dsh.bundle` in `package.json`, and carries the `dsh-plugin` GitHub topic.
2. Fork the directory repository and add exactly one new entry under `data/plugins/` named with its slug, for example `Dank1ng6667__dsh-team-auto-delegation.yml`. Do not edit the generated READMEs by hand.
3. Follow the current directory [contributing guide](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md). At the time of this release the entry shape is:

   ```yaml
   url: https://github.com/Dank1ng6667/dsh-team-auto-delegation
   name: Dank1ng6667/dsh-team-auto-delegation
   category: workflow
   description:
     en: Requires explicit effort for native subagent calls and adds a first-delegation gate in DSH Agent Teams.
     zh: 在 DSH 智能体团队中要求原生子代理调用显式选择低、高或最高推理强度，并在符合条件的原生根代理上先委派再直接工作。
   icon: https://raw.githubusercontent.com/Dank1ng6667/dsh-team-auto-delegation/main/assets/icon-180.png
   tarball: https://github.com/Dank1ng6667/dsh-team-auto-delegation/releases/download/v0.1.0/dsh-team-auto-delegation-0.1.0.tgz
   ```

   The storefront YAML is a submission for review, not this project's package manifest. The `tarball` field uses a fixed release tag; use a version-free asset name with `releases/latest/download` if later releases should be picked up automatically by the same URL.
4. Open a normal pull request with the entry and its truthful description. The directory's CI checks manifest presence, repository age, formatting, and generated README consistency; a maintainer performs the human review. Merge is controlled by its maintainers.

## Optional native DSH index

To distribute through a DSH custom index, host a UTF-8 JSON `index.json` following the installed DSH's format-1 schema. For a Git entry, pin the exact commit; for a published npm package, use `{ "type": "npm" }`. Keep the index's `engines.dsh` and version aligned with the package itself. This is an independently hosted index, not an official listing.

## After a release

- For an invalid release, prefer attaching a corrected patch release rather than silently rewriting a tag others may already use. Record any withdrawn or bad artifact clearly in the changelog or release notes.
- Unpublishing a public GitHub repository or npm version is not guaranteed to erase copies, forks, caches, or third-party mirrors. Maintainers should preserve the original commit/tag history or issue an explicit advisory instead.
