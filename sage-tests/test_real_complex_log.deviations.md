# test_real_complex_log: deviations from Sage 10.10

Lines of `test_real_complex_log.out` that are Sagebrush's; every other line is Sage's.

The line that counts: how many of the field's own values differ from the exact ones rounded once. All other lines print the exact ones, to several hundred bits, rounded once, and are Sage's output.

Each part of a value is here the exact value rounded once to the field's precision (`design/sage-deviations.md`, "Complex numbers: each part is rounded once"). Sage rounds inside the computation too, so its last digits, or a part that should be 0, can be off. Next to $|z| = 1$ the real part has all its digits, where Sage prints 0 or loses most of them.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 4 | `1.00000000000000e-10*I 9.31777321532261e-10 + 9.53674315517782e-7*I -7.95807864051629e-13 + 4.76837158203523e-7*I 0.927295218001612*I` | `5.00000000000000e-21 + 1.00000000000000e-10*I 9.31777321531837e-10 + 9.53674315517782e-7*I -7.95807864051532e-13 + 4.76837158203523e-7*I 2.22044604925031e-17 + 0.927295218001612*I` |
| 5 | `691.122101488494 + 0.785398163397448*I -690.775527898164 + 9.99999999966667e-6*I 690.775527898214 - 1.57079632679490*I 1.57079632679490*I` | `691.122101488494 + 0.785398163397448*I -690.775527898164 + 9.99999999966667e-6*I 690.775527898214 - 1.57079632679490*I 1.25000000000000e-647 + 1.57079632679490*I` |
| 87 | `1.49011611938477e-8*I` | `1.11022302462516e-16 + 1.49011611938477e-8*I` |
| 88 | `-5.58793546330538e-9 + 0.0000610351566289561*I` | `-5.58793545116232e-9 + 0.0000610351566289561*I` |
| 89 | `0.643501108793284*I` | `2.22044604925031e-17 + 0.643501108793284*I` |
| 90 | `2.21429743558818*I` | `2.22044604925031e-17 + 2.21429743558818*I` |
| 91 | `1.57079632679490*I` | `2.78134232313400e-309 + 1.57079632679490*I` |
| 233 | `values that differ from the exact one rounded once: 62 of 144` | `values that differ from the exact one rounded once: 0 of 144` |
