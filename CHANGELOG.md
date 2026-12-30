# Changelog

All notable changes to this connector are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

- Changed: a people search reports its usage as a billed call with its own cost, which is zero. This needs SDK 2.17.0 or later.
- Changed: `cinatra/logo.svg` is now Apollo's own mark.
- Added: the manifest states that the saved connection serves the whole installation (`installationWideConnectionKeys`).
- Fixed: a save of one setting keeps the settings beside it as they are stored at that moment. This needs a Cinatra version whose settings service has `update`.

## 0.1.3

- Converted the connector to the schema-config surface: configuration renders from a declared config schema instead of a custom React page, configuring fully at runtime with no image rebuild.
- Removed the extension-rendered connection-status pill.
- Re-publishing restores the connector's registry metadata that a prior publisher bug had stripped, fixing installation.
