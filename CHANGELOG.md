# Changelog

All notable changes to this project are documented in this file. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Initial public release as `@promontis/threejs-pom`.
- `createPomMaterial` entry point: a single function that takes a flat texture
  set plus optional `depth` / `repeat` and returns a configured
  `MeshStandardNodeMaterial`. POM is enabled automatically when a `height`
  texture is supplied.
- `material.pom.depth` and `material.pom.repeat` exposed as live uniforms so
  callers can tweak the effect at runtime without rebuilding the material.
- Demo viewer split into `demo/` with Poly Haven and PBRPX texture browsing.

[Unreleased]: https://github.com/promontis/threejs-pom/compare/v0.1.0...HEAD
