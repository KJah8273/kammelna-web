# Unity Build Automation attempt 1

Source: `29c4182ba5be26cc433f2bd6b3d453f3cbca9433`.
Target: `kammelna-webgl-online`; editor: Unity 6000.3.8f1.

The build compiled the C# scripts and ran the pre-export gate. The log recorded:

- `KAMMELNA_TESTS checks=394 failures=0`
- `KAMMELNA_UI_TESTS_OK checks=19`
- Online presentation: `checks=11 failures=1`

The failing regression was “A newer poll does not acknowledge an in-flight native
action”. Its serialized fixture was rejected as an unsupported room view before
the new version could be applied. Unity's inline class serialization converts
null objects to default objects, so a missing previous trick needed explicit
handling at the decoder boundary.

The pre-export hook aborted the build. No new player was exported or published
from this attempt. The subsequent fix adds raw server JSON fixtures and keeps
malformed nonempty table data rejected.

[Build dashboard](https://cloud.unity.com/organizations/18968509149608/projects/fc16d10b-06a2-4f37-8319-3c1bc83a0a2a/cloud-build/buildtargets/kammelna-webgl-online/builds/1)

[Unity serialization rules](https://docs.unity.com/en-us/engine/6000.3/manual/scripting/compilation-and-code-reload/script-serialization/rules)
