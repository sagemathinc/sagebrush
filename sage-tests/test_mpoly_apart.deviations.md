# test_mpoly_apart: deviations from Sage 10.10

Lines of `test_mpoly_apart.out` that are Sagebrush's; every other line is Sage's:

- Where the coefficient rings have a variable in common in another order (`QQ['z,x']` and `RR['z,w']`), Sage has no common parent and refuses, and `==` is `False`. Here the polynomial is read by the names of its variables.
- Beside a real or complex polynomial the fractions are exact here, `1` for `1.00000000000000` (`design/sage-deviations/real-nested-fractions.md`).
- The rest is the order in which the terms are printed.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 3 | `(z*y + 1.00000000000000)/y` | `(z*y + 1)/y` |
| 4 | `(z*y + 1.00000000000000)/y` | `(z*y + 1)/y` |
| 5 | `(-z*y + 1.00000000000000)/y` | `(-z*y + 1)/y` |
| 6 | `(z*y - 1.00000000000000)/y` | `(z*y - 1)/y` |
| 7 | `1.00000000000000/(z*y)` | `1/(z*y)` |
| 15 | `(y^2 - 1.00000000000000)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 18 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 19 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 20 | `(-x*y + 1.00000000000000)/y` | `(-x*y + 1)/y` |
| 21 | `(x*y - 1.00000000000000)/y` | `(x*y - 1)/y` |
| 22 | `1.00000000000000/(x*y)` | `1/(x*y)` |
| 30 | `(y^2 - 1.00000000000000)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 57 | `False` | `True` |
| 59 | `refused` | `(x*y^2 + y)/(y + x)` |
| 60 | `refused` | `(y^2 - 1)/(y + x)` |
| 63 | `(z*y + 1.00000000000000)/y` | `(z*y + 1)/y` |
| 64 | `(z*y + 1.00000000000000)/y` | `(z*y + 1)/y` |
| 65 | `(-z*y + 1.00000000000000)/y` | `(-z*y + 1)/y` |
| 66 | `(z*y - 1.00000000000000)/y` | `(z*y - 1)/y` |
| 67 | `1.00000000000000/(z*y)` | `1/(z*y)` |
| 75 | `(y^2 - 1.00000000000000)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 78 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 79 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 80 | `(-x*y + 1.00000000000000)/y` | `(-x*y + 1)/y` |
| 81 | `(x*y - 1.00000000000000)/y` | `(x*y - 1)/y` |
| 82 | `1.00000000000000/(x*y)` | `1/(x*y)` |
| 90 | `(y^2 - 1.00000000000000)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 117 | `False` | `True` |
| 119 | `refused` | `(x*y^2 + y)/(y + x)` |
| 120 | `refused` | `(y^2 - 1)/(y + x)` |
| 123 | `(z*y + 1.0)/y` | `(z*y + 1)/y` |
| 124 | `(z*y + 1.0)/y` | `(z*y + 1)/y` |
| 125 | `(-z*y + 1.0)/y` | `(-z*y + 1)/y` |
| 126 | `(z*y - 1.0)/y` | `(z*y - 1)/y` |
| 127 | `1.0/(z*y)` | `1/(z*y)` |
| 135 | `(y^2 - 1.0)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 138 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 139 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 140 | `(-x*y + 1.0)/y` | `(-x*y + 1)/y` |
| 141 | `(x*y - 1.0)/y` | `(x*y - 1)/y` |
| 142 | `1.0/(x*y)` | `1/(x*y)` |
| 150 | `(y^2 - 1.0)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 177 | `False` | `True` |
| 179 | `refused` | `(x*y^2 + y)/(y + x)` |
| 180 | `refused` | `(y^2 - 1)/(y + x)` |
| 183 | `(z*y + 1.0)/y` | `(z*y + 1)/y` |
| 184 | `(z*y + 1.0)/y` | `(z*y + 1)/y` |
| 185 | `(-z*y + 1.0)/y` | `(-z*y + 1)/y` |
| 186 | `(z*y - 1.0)/y` | `(z*y - 1)/y` |
| 187 | `1.0/(z*y)` | `1/(z*y)` |
| 195 | `(y^2 - 1.0)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 198 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 199 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 200 | `(-x*y + 1.0)/y` | `(-x*y + 1)/y` |
| 201 | `(x*y - 1.0)/y` | `(x*y - 1)/y` |
| 202 | `1.0/(x*y)` | `1/(x*y)` |
| 210 | `(y^2 - 1.0)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 237 | `False` | `True` |
| 239 | `refused` | `(x*y^2 + y)/(y + x)` |
| 240 | `refused` | `(y^2 - 1)/(y + x)` |
| 254 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 255 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 269 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 270 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 297 | `False` | `True` |
| 299 | `refused` | `(x*y^2 + y)/(y + x)` |
| 300 | `refused` | `(y^2 - 1)/(y + x)` |
| 314 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 315 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 329 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 330 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 344 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 345 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 357 | `False` | `True` |
| 359 | `refused` | `(x*y^2 + y)/(y + x)` |
| 360 | `refused` | `(y^2 - 1)/(y + x)` |
| 374 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 375 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 389 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 390 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 417 | `False` | `True` |
| 419 | `refused` | `(x*y^2 + y)/(y + x)` |
| 420 | `refused` | `(y^2 - 1)/(y + x)` |
| 434 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 435 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 449 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 450 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 477 | `False` | `True` |
| 479 | `refused` | `(x*y^2 + y)/(y + x)` |
| 480 | `refused` | `(y^2 - 1)/(y + x)` |
| 481 | `refused` | `z/y` |
| 482 | `refused` | `z/y` |
| 483 | `refused` | `(z*y + 1)/y` |
| 484 | `refused` | `(z*y + 1)/y` |
| 485 | `refused` | `(-z*y + 1)/y` |
| 486 | `refused` | `(z*y - 1)/y` |
| 487 | `refused` | `1/(z*y)` |
| 488 | `refused` | `z*y` |
| 489 | `refused` | `False` |
| 490 | `refused` | `False` |
| 492 | `False` | `True` |
| 493 | `refused` | `True` |
| 494 | `refused` | `(x*y^2 + y)/(y + x)` |
| 495 | `refused` | `(y^2 - 1)/(y + x)` |
| 496 | `refused` | `x/y` |
| 497 | `refused` | `x/y` |
| 498 | `refused` | `(x*y + 1)/y` |
| 499 | `refused` | `(x*y + 1)/y` |
| 500 | `refused` | `(-x*y + 1)/y` |
| 501 | `refused` | `(x*y - 1)/y` |
| 502 | `refused` | `1/(x*y)` |
| 503 | `refused` | `x*y` |
| 504 | `refused` | `False` |
| 505 | `refused` | `False` |
| 507 | `False` | `True` |
| 508 | `refused` | `True` |
| 509 | `refused` | `(x*y^2 + y)/(y + x)` |
| 510 | `refused` | `(y^2 - 1)/(y + x)` |
| 511 | `refused` | `z/y` |
| 512 | `refused` | `z/y` |
| 513 | `refused` | `(z*y + 1.00000000000000)/y` |
| 514 | `refused` | `(z*y + 1.00000000000000)/y` |
| 515 | `refused` | `(-z*y + 1.00000000000000)/y` |
| 516 | `refused` | `(z*y - 1.00000000000000)/y` |
| 517 | `refused` | `1.00000000000000/(z*y)` |
| 518 | `refused` | `z*y` |
| 519 | `refused` | `True` |
| 520 | `refused` | `True` |
| 523 | `refused` | `True` |
| 524 | `refused` | `(x*y^2 + y)/(y + x)` |
| 525 | `refused` | `(y^2 - 1.00000000000000)/(y + x)` |
| 537 | `False` | `True` |
| 539 | `refused` | `(x*y^2 + y)/(y + x)` |
| 540 | `refused` | `(y^2 - 1)/(y + x)` |
| 541 | `refused` | `z/y` |
| 542 | `refused` | `z/y` |
| 543 | `refused` | `(z*y + 1)/y` |
| 544 | `refused` | `(z*y + 1)/y` |
| 545 | `refused` | `(-z*y + 1)/y` |
| 546 | `refused` | `(z*y - 1)/y` |
| 547 | `refused` | `1/(z*y)` |
| 548 | `refused` | `z*y` |
| 549 | `refused` | `False` |
| 550 | `refused` | `False` |
| 552 | `False` | `True` |
| 553 | `refused` | `True` |
| 554 | `refused` | `(x*y^2 + y)/(y + x)` |
| 555 | `refused` | `(y^2 - 1)/(y + x)` |
| 556 | `refused` | `x/y` |
| 557 | `refused` | `x/y` |
| 558 | `refused` | `(x*y + 1)/y` |
| 559 | `refused` | `(x*y + 1)/y` |
| 560 | `refused` | `(-x*y + 1)/y` |
| 561 | `refused` | `(x*y - 1)/y` |
| 562 | `refused` | `1/(x*y)` |
| 563 | `refused` | `x*y` |
| 564 | `refused` | `False` |
| 565 | `refused` | `False` |
| 567 | `False` | `True` |
| 568 | `refused` | `True` |
| 569 | `refused` | `(x*y^2 + y)/(y + x)` |
| 570 | `refused` | `(y^2 - 1)/(y + x)` |
| 571 | `refused` | `z/y` |
| 572 | `refused` | `z/y` |
| 573 | `refused` | `(z*y + 1.00000000000000)/y` |
| 574 | `refused` | `(z*y + 1.00000000000000)/y` |
| 575 | `refused` | `(-z*y + 1.00000000000000)/y` |
| 576 | `refused` | `(z*y - 1.00000000000000)/y` |
| 577 | `refused` | `1.00000000000000/(z*y)` |
| 578 | `refused` | `z*y` |
| 579 | `refused` | `True` |
| 580 | `refused` | `True` |
| 583 | `refused` | `True` |
| 584 | `refused` | `(x*y^2 + y)/(y + x)` |
| 585 | `refused` | `(y^2 - 1.00000000000000)/(y + x)` |
| 597 | `False` | `True` |
| 599 | `refused` | `(x*y^2 + y)/(y + x)` |
| 600 | `refused` | `(y^2 - 1)/(y + x)` |
| 601 | `refused` | `z/y` |
| 602 | `refused` | `z/y` |
| 603 | `refused` | `(z*y + 1)/y` |
| 604 | `refused` | `(z*y + 1)/y` |
| 605 | `refused` | `(-z*y + 1)/y` |
| 606 | `refused` | `(z*y - 1)/y` |
| 607 | `refused` | `1/(z*y)` |
| 608 | `refused` | `z*y` |
| 609 | `refused` | `False` |
| 610 | `refused` | `False` |
| 612 | `False` | `True` |
| 613 | `refused` | `True` |
| 614 | `refused` | `(x*y^2 + y)/(y + x)` |
| 615 | `refused` | `(y^2 - 1)/(y + x)` |
| 616 | `refused` | `x/y` |
| 617 | `refused` | `x/y` |
| 618 | `refused` | `(x*y + 1)/y` |
| 619 | `refused` | `(x*y + 1)/y` |
| 620 | `refused` | `(-x*y + 1)/y` |
| 621 | `refused` | `(x*y - 1)/y` |
| 622 | `refused` | `1/(x*y)` |
| 623 | `refused` | `x*y` |
| 624 | `refused` | `False` |
| 625 | `refused` | `False` |
| 627 | `False` | `True` |
| 628 | `refused` | `True` |
| 629 | `refused` | `(x*y^2 + y)/(y + x)` |
| 630 | `refused` | `(y^2 - 1)/(y + x)` |
| 631 | `refused` | `z/y` |
| 632 | `refused` | `z/y` |
| 633 | `refused` | `(z*y + 1.0)/y` |
| 634 | `refused` | `(z*y + 1.0)/y` |
| 635 | `refused` | `(-z*y + 1.0)/y` |
| 636 | `refused` | `(z*y - 1.0)/y` |
| 637 | `refused` | `1.0/(z*y)` |
| 638 | `refused` | `z*y` |
| 639 | `refused` | `True` |
| 640 | `refused` | `True` |
| 643 | `refused` | `True` |
| 644 | `refused` | `(x*y^2 + y)/(y + x)` |
| 645 | `refused` | `(y^2 - 1.0)/(y + x)` |
| 657 | `False` | `True` |
| 659 | `refused` | `(x*y^2 + y)/(y + x)` |
| 660 | `refused` | `(y^2 - 1)/(y + x)` |
| 661 | `refused` | `z/y` |
| 662 | `refused` | `z/y` |
| 663 | `refused` | `(z*y + 1)/y` |
| 664 | `refused` | `(z*y + 1)/y` |
| 665 | `refused` | `(-z*y + 1)/y` |
| 666 | `refused` | `(z*y - 1)/y` |
| 667 | `refused` | `1/(z*y)` |
| 668 | `refused` | `z*y` |
| 669 | `refused` | `False` |
| 670 | `refused` | `False` |
| 672 | `False` | `True` |
| 673 | `refused` | `True` |
| 674 | `refused` | `(x*y^2 + y)/(y + x)` |
| 675 | `refused` | `(y^2 - 1)/(y + x)` |
| 676 | `refused` | `x/y` |
| 677 | `refused` | `x/y` |
| 678 | `refused` | `(x*y + 1)/y` |
| 679 | `refused` | `(x*y + 1)/y` |
| 680 | `refused` | `(-x*y + 1)/y` |
| 681 | `refused` | `(x*y - 1)/y` |
| 682 | `refused` | `1/(x*y)` |
| 683 | `refused` | `x*y` |
| 684 | `refused` | `False` |
| 685 | `refused` | `False` |
| 687 | `False` | `True` |
| 688 | `refused` | `True` |
| 689 | `refused` | `(x*y^2 + y)/(y + x)` |
| 690 | `refused` | `(y^2 - 1)/(y + x)` |
| 691 | `refused` | `z/y` |
| 692 | `refused` | `z/y` |
| 693 | `refused` | `(z*y + 1.0)/y` |
| 694 | `refused` | `(z*y + 1.0)/y` |
| 695 | `refused` | `(-z*y + 1.0)/y` |
| 696 | `refused` | `(z*y - 1.0)/y` |
| 697 | `refused` | `1.0/(z*y)` |
| 698 | `refused` | `z*y` |
| 699 | `refused` | `True` |
| 700 | `refused` | `True` |
| 703 | `refused` | `True` |
| 704 | `refused` | `(x*y^2 + y)/(y + x)` |
| 705 | `refused` | `(y^2 - 1.0)/(y + x)` |
| 717 | `False` | `True` |
| 719 | `refused` | `(x*y^2 + y)/(y + x)` |
| 720 | `refused` | `(y^2 - 1)/(y + x)` |
| 721 | `refused` | `z/y` |
| 722 | `refused` | `z/y` |
| 723 | `refused` | `(z*y + 1)/y` |
| 724 | `refused` | `(z*y + 1)/y` |
| 725 | `refused` | `(-z*y + 1)/y` |
| 726 | `refused` | `(z*y - 1)/y` |
| 727 | `refused` | `1/(z*y)` |
| 728 | `refused` | `z*y` |
| 729 | `refused` | `False` |
| 730 | `refused` | `False` |
| 732 | `False` | `True` |
| 733 | `refused` | `True` |
| 734 | `refused` | `(x*y^2 + y)/(y + x)` |
| 735 | `refused` | `(y^2 - 1)/(y + x)` |
| 736 | `refused` | `x/y` |
| 737 | `refused` | `x/y` |
| 738 | `refused` | `(x*y + 1)/y` |
| 739 | `refused` | `(x*y + 1)/y` |
| 740 | `refused` | `(-x*y + 1)/y` |
| 741 | `refused` | `(x*y - 1)/y` |
| 742 | `refused` | `1/(x*y)` |
| 743 | `refused` | `x*y` |
| 744 | `refused` | `False` |
| 745 | `refused` | `False` |
| 747 | `False` | `True` |
| 748 | `refused` | `True` |
| 749 | `refused` | `(x*y^2 + y)/(y + x)` |
| 750 | `refused` | `(y^2 - 1)/(y + x)` |
| 751 | `refused` | `z/y` |
| 752 | `refused` | `z/y` |
| 753 | `refused` | `(z*y + 1)/y` |
| 754 | `refused` | `(z*y + 1)/y` |
| 755 | `refused` | `(-z*y + 1)/y` |
| 756 | `refused` | `(z*y - 1)/y` |
| 757 | `refused` | `1/(z*y)` |
| 758 | `refused` | `z*y` |
| 759 | `refused` | `True` |
| 760 | `refused` | `True` |
| 763 | `refused` | `True` |
| 764 | `refused` | `(x*y^2 + y)/(y + x)` |
| 765 | `refused` | `(y^2 - 1)/(y + x)` |
| 777 | `False` | `True` |
| 779 | `refused` | `(x*y^2 + y)/(y + x)` |
| 780 | `refused` | `(y^2 - 1)/(y + x)` |
| 781 | `refused` | `z/y` |
| 782 | `refused` | `z/y` |
| 783 | `refused` | `(z*y + 1)/y` |
| 784 | `refused` | `(z*y + 1)/y` |
| 785 | `refused` | `(-z*y + 1)/y` |
| 786 | `refused` | `(z*y - 1)/y` |
| 787 | `refused` | `1/(z*y)` |
| 788 | `refused` | `z*y` |
| 789 | `refused` | `False` |
| 790 | `refused` | `False` |
| 792 | `False` | `True` |
| 793 | `refused` | `True` |
| 794 | `refused` | `(x*y^2 + y)/(y + x)` |
| 795 | `refused` | `(y^2 - 1)/(y + x)` |
| 796 | `refused` | `x/y` |
| 797 | `refused` | `x/y` |
| 798 | `refused` | `(x*y + 1)/y` |
| 799 | `refused` | `(x*y + 1)/y` |
| 800 | `refused` | `(-x*y + 1)/y` |
| 801 | `refused` | `(x*y - 1)/y` |
| 802 | `refused` | `1/(x*y)` |
| 803 | `refused` | `x*y` |
| 804 | `refused` | `False` |
| 805 | `refused` | `False` |
| 807 | `False` | `True` |
| 808 | `refused` | `True` |
| 809 | `refused` | `(x*y^2 + y)/(y + x)` |
| 810 | `refused` | `(y^2 - 1)/(y + x)` |
| 811 | `refused` | `z/y` |
| 812 | `refused` | `z/y` |
| 813 | `refused` | `(z*y + 1)/y` |
| 814 | `refused` | `(z*y + 1)/y` |
| 815 | `refused` | `(-z*y + 1)/y` |
| 816 | `refused` | `(z*y - 1)/y` |
| 817 | `refused` | `1/(z*y)` |
| 818 | `refused` | `z*y` |
| 819 | `refused` | `False` |
| 820 | `refused` | `False` |
| 823 | `refused` | `True` |
| 824 | `refused` | `(x*y^2 + y)/(y + x)` |
| 825 | `refused` | `(y^2 - 1)/(y + x)` |
| 837 | `False` | `True` |
| 839 | `refused` | `(x*y^2 + y)/(y + x)` |
| 840 | `refused` | `(y^2 - 1)/(y + x)` |
| 841 | `refused` | `z/y` |
| 842 | `refused` | `z/y` |
| 843 | `refused` | `(z*y + 1)/y` |
| 844 | `refused` | `(z*y + 1)/y` |
| 845 | `refused` | `(-z*y + 1)/y` |
| 846 | `refused` | `(z*y - 1)/y` |
| 847 | `refused` | `1/(z*y)` |
| 848 | `refused` | `z*y` |
| 849 | `refused` | `False` |
| 850 | `refused` | `False` |
| 852 | `False` | `True` |
| 853 | `refused` | `True` |
| 854 | `refused` | `(x*y^2 + y)/(y + x)` |
| 855 | `refused` | `(y^2 - 1)/(y + x)` |
| 856 | `refused` | `x/y` |
| 857 | `refused` | `x/y` |
| 858 | `refused` | `(x*y + 1)/y` |
| 859 | `refused` | `(x*y + 1)/y` |
| 860 | `refused` | `(-x*y + 1)/y` |
| 861 | `refused` | `(x*y - 1)/y` |
| 862 | `refused` | `1/(x*y)` |
| 863 | `refused` | `x*y` |
| 864 | `refused` | `False` |
| 865 | `refused` | `False` |
| 867 | `False` | `True` |
| 868 | `refused` | `True` |
| 869 | `refused` | `(x*y^2 + y)/(y + x)` |
| 870 | `refused` | `(y^2 - 1)/(y + x)` |
| 871 | `refused` | `z/y` |
| 872 | `refused` | `z/y` |
| 873 | `refused` | `(z*y + 1)/y` |
| 874 | `refused` | `(z*y + 1)/y` |
| 875 | `refused` | `(-z*y + 1)/y` |
| 876 | `refused` | `(z*y - 1)/y` |
| 877 | `refused` | `1/(z*y)` |
| 878 | `refused` | `z*y` |
| 879 | `refused` | `True` |
| 880 | `refused` | `True` |
| 883 | `refused` | `True` |
| 884 | `refused` | `(x*y^2 + y)/(y + x)` |
| 885 | `refused` | `(y^2 - 1)/(y + x)` |
| 897 | `False` | `True` |
| 899 | `refused` | `(x*y^2 + y)/(y + x)` |
| 900 | `refused` | `(y^2 - 1)/(y + x)` |
| 901 | `refused` | `z/y` |
| 902 | `refused` | `z/y` |
| 903 | `refused` | `(z*y + 1)/y` |
| 904 | `refused` | `(z*y + 1)/y` |
| 905 | `refused` | `(-z*y + 1)/y` |
| 906 | `refused` | `(z*y - 1)/y` |
| 907 | `refused` | `1/(z*y)` |
| 908 | `refused` | `z*y` |
| 909 | `refused` | `False` |
| 910 | `refused` | `False` |
| 912 | `False` | `True` |
| 913 | `refused` | `True` |
| 914 | `refused` | `(x*y^2 + y)/(y + x)` |
| 915 | `refused` | `(y^2 - 1)/(y + x)` |
| 916 | `refused` | `x/y` |
| 917 | `refused` | `x/y` |
| 918 | `refused` | `(x*y + 1)/y` |
| 919 | `refused` | `(x*y + 1)/y` |
| 920 | `refused` | `(-x*y + 1)/y` |
| 921 | `refused` | `(x*y - 1)/y` |
| 922 | `refused` | `1/(x*y)` |
| 923 | `refused` | `x*y` |
| 924 | `refused` | `False` |
| 925 | `refused` | `False` |
| 927 | `False` | `True` |
| 928 | `refused` | `True` |
| 929 | `refused` | `(x*y^2 + y)/(y + x)` |
| 930 | `refused` | `(y^2 - 1)/(y + x)` |
| 931 | `refused` | `z/y` |
| 932 | `refused` | `z/y` |
| 933 | `refused` | `(z*y + 1)/y` |
| 934 | `refused` | `(z*y + 1)/y` |
| 935 | `refused` | `(-z*y + 1)/y` |
| 936 | `refused` | `(z*y - 1)/y` |
| 937 | `refused` | `1/(z*y)` |
| 938 | `refused` | `z*y` |
| 939 | `refused` | `True` |
| 940 | `refused` | `True` |
| 943 | `refused` | `True` |
| 944 | `refused` | `(x*y^2 + y)/(y + x)` |
| 945 | `refused` | `(y^2 - 1)/(y + x)` |
| 957 | `False` | `True` |
| 959 | `refused` | `(x*y^2 + y)/(y + x)` |
| 960 | `refused` | `(y^2 - 1)/(y + x)` |
