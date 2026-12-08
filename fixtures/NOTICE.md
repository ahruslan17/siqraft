# Third-party fixtures

The files in `fixtures/si/` are copied verbatim from the SI repository:

- Source: <https://github.com/VladimirKhil/SI>
- Commit: `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc`
- Files:
  - `test/Common/SIPackages.Tests/test.siq`
  - `test/Common/SIPackages.Tests/AdvancedTypesTest.xml`
  - `test/Common/SIPackages.Tests/ContentPlacementTest.xml`
  - `test/Common/SIPackages.Tests/GlobalDataTest.xml`
  - `test/Common/SIPackages.Tests/ScriptTest.xml`
- License: MIT

The XML files are raw `content.xml` documents. `scripts/fixtures.sh build-xml`
wraps each of them into a `.siq` archive at build time; those archives are not
committed.

## MIT License

Copyright (c) 2002 - 2020 VladimirKhil

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
