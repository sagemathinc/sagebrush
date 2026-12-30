# test_sr_rr_huge_powers: deviations from Sage 10.10

Lines of `test_sr_rr_huge_powers.out` that are Sagebrush's; every other line is Sage's.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 156 | `1.01015066705908*I  0x0.0p+0,0x1.02993bef0d24ep+0  1.01015066705908*I  0x0.0p+0,0x1.02993bef0d24ep+0` | `1.01015066705908*I  0x0.0p+0,0x1.02993bef0d258p+0  1.01015066705908*I  0x0.0p+0,0x1.02993bef0d258p+0` |
| 157 | `2.71841774141704*I  0x0.0p+0,0x1.5bf51cd0204d9p+1  2.71841774141704*I  0x0.0p+0,0x1.5bf51cd0204d9p+1` | `2.71841774141761*I  0x0.0p+0,0x1.5bf51cd0209dap+1  2.71841774141761*I  0x0.0p+0,0x1.5bf51cd0209dap+1` |
| 158 | `-0.367861048272654*I  0x0.0p+0,-0x1.78b0910f369b7p-2  -0.367861048272654*I  0x0.0p+0,-0x1.78b0910f369b7p-2` | `-0.367861048272337*I  0x0.0p+0,-0x1.78b0910f35364p-2  -0.367861048272337*I  0x0.0p+0,-0x1.78b0910f35364p-2` |
| 159 | `2.67471099305668e43  0x1.330ab10a1c0d6p+144,-0x0.0p+0  2.67471099305668e43  0x1.330ab10a1c0d6p+144,-0x0.0p+0` | `2.67471099311269e43  0x1.330ab10a37aa5p+144,-0x0.0p+0  2.67471099311269e43  0x1.330ab10a37aa5p+144,-0x0.0p+0` |
