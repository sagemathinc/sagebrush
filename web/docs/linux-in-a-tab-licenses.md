<!-- description: What Linux in a browser tab is made of, for Claude and Codex in the browser: each program's exact version and license, and where its source code is. -->
# Licenses and source: Linux in a tab

When Claude or Codex works in your browser, it does so in a small Linux system inside the page. Most of that system is other people's work, much of it open source under licenses that give you the right to its source code. This page lists what we serve for it, in which version, and where the source is.

It's about the Linux system only. The licenses of Sagebrush itself and of the libraries built into it are in [a file of their own](/THIRD-PARTY-NOTICES.txt).

The source code of the open source programs in it, except naga, Codex and xterm.js, is also together [in one repository of ours](https://github.com/sagemathinc/sagebrush-linux-sources), in the exact versions we serve, each file with its checksum.

## The Linux kernel and unkernel {#kernel}

[unkernel](https://github.com/pithings/unkernel) runs a real Linux kernel in a web page. We serve its files as published, unchanged, in version 0.3.0-261211-8c60aa6.

| Part | Version | License | Source |
| --- | --- | --- | --- |
| unkernel | 0.3.0-261211-8c60aa6 | GPL 2.0 or later; the part that runs as JavaScript in the page: MIT | [that version](https://github.com/pithings/unkernel/tree/8c60aa603a3e57e385b2abc7217702faf9a6cf81) |
| Linux | 7.3.8 | GPL 2.0 | [kernel.org](https://cdn.kernel.org/pub/linux/kernel/v7.x/linux-7.3.8.tar.xz), with [unkernel's changes](https://github.com/pithings/unkernel/tree/8c60aa603a3e57e385b2abc7217702faf9a6cf81/kernel/patches/linux) |
| BusyBox | 1.37.0, Alpine Linux's package 1.37.0-r32 | GPL 2.0 | [busybox.net](https://busybox.net/downloads/busybox-1.37.0.tar.bz2), with [Alpine's changes](https://gitlab.alpinelinux.org/alpine/aports/-/tree/b52cea3aa8201f39769a614bd1a3d422eafc8a1c/main/busybox) |
| virglrenderer | 1.3.0 | MIT; with unkernel's additions: GPL 2.0 or later | [its repository](https://gitlab.freedesktop.org/virgl/virglrenderer/-/tree/1.3.0), with [unkernel's changes](https://github.com/pithings/unkernel/tree/8c60aa603a3e57e385b2abc7217702faf9a6cf81/gl) |
| Vulkan translator, with naga | 0.3.0-261211-8c60aa6 | GPL 2.0 or later; naga: MIT or Apache 2.0 | [in unkernel](https://github.com/pithings/unkernel/tree/8c60aa603a3e57e385b2abc7217702faf9a6cf81/vk) |

virglrenderer and the Vulkan translator are for graphics, which Linux doesn't use here: we have their files beside the others, and your browser doesn't download them.

How unkernel's files are built from this source is described [in its repository](https://github.com/pithings/unkernel/blob/8c60aa603a3e57e385b2abc7217702faf9a6cf81/README.md). The copyright notices of the parts it contains, in full, are in its [list of third-party software](https://github.com/pithings/unkernel/blob/8c60aa603a3e57e385b2abc7217702faf9a6cf81/THIRD-PARTY.md).

## The two agents {#agents}

We pass both on as their makers publish them, unchanged.

| Program | Version | License |
| --- | --- | --- |
| Claude Code | 2.1.354 | © Anthropic. Not open source: [Anthropic's terms](https://code.claude.com/docs/en/legal-and-compliance) apply |
| Codex | 0.177.4 | Apache 2.0, [source](https://github.com/openai/codex/tree/rust-v0.177.4) |

The terminal they're shown in is [xterm.js](https://github.com/xtermjs/xterm.js/tree/6.0.0) 6.0.0 with its web links addon 0.12.0, both under the MIT license.

## Debian {#debian}

The programs in the Linux system, such as its shell, are Debian 13.7's, as unkernel packs them (image debian-13.7-f690ed220a14dcec). It contains 151 of Debian's packages, built from the 106 source packages below. Each version links to its source in Debian's archive. The license of each package is in the system itself, in `/usr/share/doc/PACKAGE/copyright`.

unkernel adds two programs that aren't Debian's:

| Program | Version | License | Source |
| --- | --- | --- | --- |
| wland's relay | 0.1.0-261208-e72f4c9 | MPL 2.0 and MIT | [that version](https://github.com/pithings/wland/tree/v0.1.0-261208-e72f4c9) |
| xwayland-satellite | 0.8.3 | MPL 2.0 | [that version](https://github.com/Supreeeme/xwayland-satellite/tree/v0.8.3) |

| Source package | Version | Packages in the system |
| --- | --- | --- |
| acl | [2.3.2-2](https://snapshot.debian.org/package/acl/2.3.2-2/) | libacl1 |
| apparmor | [4.1.0-1](https://snapshot.debian.org/package/apparmor/4.1.0-1/) | libapparmor1 |
| apt | [3.0.4](https://snapshot.debian.org/package/apt/3.0.4/) | apt, libapt-pkg7.0 |
| attr | [1:2.5.2-3](https://snapshot.debian.org/package/attr/1:2.5.2-3/) | libattr1 |
| audit | [1:4.0.2-2+deb13u1](https://snapshot.debian.org/package/audit/1:4.0.2-2%2Bdeb13u1/) | libaudit-common, libaudit1 |
| base-files | [13.8+deb13u7](https://snapshot.debian.org/package/base-files/13.8%2Bdeb13u7/) | base-files |
| base-passwd | [3.6.7](https://snapshot.debian.org/package/base-passwd/3.6.7/) | base-passwd |
| bash | [5.2.37-2](https://snapshot.debian.org/package/bash/5.2.37-2/) | bash |
| brotli | [1.1.0-2+deb13u1](https://snapshot.debian.org/package/brotli/1.1.0-2%2Bdeb13u1/) | libbrotli1 |
| bzip2 | [1.0.8-6](https://snapshot.debian.org/package/bzip2/1.0.8-6/) | libbz2-1.0 |
| ca-certificates | [20250419+deb13u1](https://snapshot.debian.org/package/ca-certificates/20250419%2Bdeb13u1/) | ca-certificates |
| cdebconf | [0.280](https://snapshot.debian.org/package/cdebconf/0.280/) | libdebconfclient0 |
| coreutils | [9.7-3](https://snapshot.debian.org/package/coreutils/9.7-3/) | coreutils |
| curl | [8.14.1-2+deb13u7](https://snapshot.debian.org/package/curl/8.14.1-2%2Bdeb13u7/) | curl, libcurl4t64 |
| cyrus-sasl2 | [2.1.28+dfsg1-9](https://snapshot.debian.org/package/cyrus-sasl2/2.1.28%2Bdfsg1-9/) | libsasl2-2, libsasl2-modules-db |
| dash | [0.5.12-12](https://snapshot.debian.org/package/dash/0.5.12-12/) | dash |
| db5.3 | [5.3.28+dfsg2-9](https://snapshot.debian.org/package/db5.3/5.3.28%2Bdfsg2-9/) | libdb5.3t64 |
| dbus | [1.16.2-2](https://snapshot.debian.org/package/dbus/1.16.2-2/) | dbus-bin, dbus-daemon, dbus-session-bus-common, libdbus-1-3 |
| debconf | [1.5.91](https://snapshot.debian.org/package/debconf/1.5.91/) | debconf |
| debian-archive-keyring | [2025.1](https://snapshot.debian.org/package/debian-archive-keyring/2025.1/) | debian-archive-keyring |
| debianutils | [5.23.2](https://snapshot.debian.org/package/debianutils/5.23.2/) | debianutils |
| diffutils | [1:3.10-4](https://snapshot.debian.org/package/diffutils/1:3.10-4/) | diffutils |
| dpkg | [1.22.22](https://snapshot.debian.org/package/dpkg/1.22.22/) | dpkg |
| e2fsprogs | [1.47.2-3](https://snapshot.debian.org/package/e2fsprogs/1.47.2-3/) | libcom-err2 |
| elfutils | [0.192-4](https://snapshot.debian.org/package/elfutils/0.192-4/) | libelf1t64 |
| expat | [2.9.0-1\~deb13u1](https://snapshot.debian.org/package/expat/2.9.0-1%7Edeb13u1/) | libexpat1 |
| findutils | [4.10.0-3](https://snapshot.debian.org/package/findutils/4.10.0-3/) | findutils |
| fontconfig | [2.15.0-2.3](https://snapshot.debian.org/package/fontconfig/2.15.0-2.3/) | fontconfig-config, libfontconfig1 |
| fonts-dejavu | [2.37-8](https://snapshot.debian.org/package/fonts-dejavu/2.37-8/) | fonts-dejavu-core, fonts-dejavu-mono |
| freetype | [2.13.3+dfsg-1+deb13u1](https://snapshot.debian.org/package/freetype/2.13.3%2Bdfsg-1%2Bdeb13u1/) | libfreetype6 |
| gcc-14 | [14.2.0-19](https://snapshot.debian.org/package/gcc-14/14.2.0-19/) | gcc-14-base, libatomic1, libgcc-s1, libstdc++6 |
| glibc | [2.41-12+deb13u4](https://snapshot.debian.org/package/glibc/2.41-12%2Bdeb13u4/) | libc-bin, libc6 |
| gmp | [2:6.3.0+dfsg-3](https://snapshot.debian.org/package/gmp/2:6.3.0%2Bdfsg-3/) | libgmp10 |
| gnutls28 | [3.8.9-3+deb13u4](https://snapshot.debian.org/package/gnutls28/3.8.9-3%2Bdeb13u4/) | libgnutls30t64 |
| grep | [3.11-4](https://snapshot.debian.org/package/grep/3.11-4/) | grep |
| gzip | [1.13-1+deb13u1](https://snapshot.debian.org/package/gzip/1.13-1%2Bdeb13u1/) | gzip |
| hostname | [3.25](https://snapshot.debian.org/package/hostname/3.25/) | hostname |
| htop | [3.4.1-5](https://snapshot.debian.org/package/htop/3.4.1-5/) | htop |
| init-system-helpers | [1.69\~deb13u1](https://snapshot.debian.org/package/init-system-helpers/1.69%7Edeb13u1/) | init-system-helpers |
| insserv | [1.26.0-1](https://snapshot.debian.org/package/insserv/1.26.0-1/) | insserv |
| iproute2 | [6.15.0-1](https://snapshot.debian.org/package/iproute2/6.15.0-1/) | iproute2 |
| iptables | [1.8.11-2](https://snapshot.debian.org/package/iptables/1.8.11-2/) | libxtables12 |
| jemalloc | [5.3.0-3](https://snapshot.debian.org/package/jemalloc/5.3.0-3/) | libjemalloc2 |
| keyutils | [1.6.3-6](https://snapshot.debian.org/package/keyutils/1.6.3-6/) | libkeyutils1 |
| krb5 | [1.21.3-5+deb13u1](https://snapshot.debian.org/package/krb5/1.21.3-5%2Bdeb13u1/) | libgssapi-krb5-2, libk5crypto3, libkrb5-3, libkrb5support0 |
| less | [668-1](https://snapshot.debian.org/package/less/668-1/) | less |
| libbpf | [1.5.0-3](https://snapshot.debian.org/package/libbpf/1.5.0-3/) | libbpf1 |
| libbsd | [0.12.2-2](https://snapshot.debian.org/package/libbsd/0.12.2-2/) | libbsd0 |
| libcap-ng | [0.8.5-4](https://snapshot.debian.org/package/libcap-ng/0.8.5-4/) | libcap-ng0 |
| libcap2 | [1:2.75-10+deb13u1](https://snapshot.debian.org/package/libcap2/1:2.75-10%2Bdeb13u1/) | libcap2, libcap2-bin |
| libevent | [2.1.13-stable-1\~deb13u1](https://snapshot.debian.org/package/libevent/2.1.13-stable-1%7Edeb13u1/) | libevent-core-2.1-7t64 |
| libffi | [3.4.8-2](https://snapshot.debian.org/package/libffi/3.4.8-2/) | libffi8 |
| libidn2 | [2.3.8-2](https://snapshot.debian.org/package/libidn2/2.3.8-2/) | libidn2-0 |
| libmd | [1.1.0-2](https://snapshot.debian.org/package/libmd/1.1.0-2/) | libmd0 |
| libmnl | [1.0.5-3](https://snapshot.debian.org/package/libmnl/1.0.5-3/) | libmnl0 |
| libpng1.6 | [1.6.48-1+deb13u6](https://snapshot.debian.org/package/libpng1.6/1.6.48-1%2Bdeb13u6/) | libpng16-16t64 |
| libpsl | [0.21.2-1.1](https://snapshot.debian.org/package/libpsl/0.21.2-1.1/) | libpsl5t64 |
| libseccomp | [2.6.0-2](https://snapshot.debian.org/package/libseccomp/2.6.0-2/) | libseccomp2 |
| libselinux | [3.8.1-1](https://snapshot.debian.org/package/libselinux/3.8.1-1/) | libselinux1 |
| libsemanage | [3.8.1-1](https://snapshot.debian.org/package/libsemanage/3.8.1-1/) | libsemanage-common, libsemanage2 |
| libsepol | [3.8.1-1](https://snapshot.debian.org/package/libsepol/3.8.1-1/) | libsepol2 |
| libssh2 | [1.11.1-1+deb13u2](https://snapshot.debian.org/package/libssh2/1.11.1-1%2Bdeb13u2/) | libssh2-1t64 |
| libtasn1-6 | [4.20.0-2+deb13u1](https://snapshot.debian.org/package/libtasn1-6/4.20.0-2%2Bdeb13u1/) | libtasn1-6 |
| libtirpc | [1.3.6+ds-1](https://snapshot.debian.org/package/libtirpc/1.3.6%2Bds-1/) | libtirpc-common, libtirpc3t64 |
| libunistring | [1.3-2](https://snapshot.debian.org/package/libunistring/1.3-2/) | libunistring5 |
| libxau | [1:1.0.11-1](https://snapshot.debian.org/package/libxau/1:1.0.11-1/) | libxau6 |
| libxcb | [1.17.0-2](https://snapshot.debian.org/package/libxcb/1.17.0-2/) | libxcb-render0, libxcb-shm0, libxcb1 |
| libxcrypt | [1:4.4.38-1](https://snapshot.debian.org/package/libxcrypt/1:4.4.38-1/) | libcrypt1 |
| libxdmcp | [1:1.1.5-1](https://snapshot.debian.org/package/libxdmcp/1:1.1.5-1/) | libxdmcp6 |
| libzstd | [1.5.7+dfsg-1](https://snapshot.debian.org/package/libzstd/1.5.7%2Bdfsg-1/) | libzstd1, zstd |
| lz4 | [1.10.0-4](https://snapshot.debian.org/package/lz4/1.10.0-4/) | liblz4-1 |
| mawk | [1.3.4.20250131-1](https://snapshot.debian.org/package/mawk/1.3.4.20250131-1/) | mawk |
| ncurses | [6.5+20250216-2](https://snapshot.debian.org/package/ncurses/6.5%2B20250216-2/) | libncursesw6, libtinfo6, ncurses-base, ncurses-bin |
| nettle | [3.10.1-1](https://snapshot.debian.org/package/nettle/3.10.1-1/) | libhogweed6t64, libnettle8t64 |
| nghttp2 | [1.64.0-1.1+deb13u1](https://snapshot.debian.org/package/nghttp2/1.64.0-1.1%2Bdeb13u1/) | libnghttp2-14 |
| nghttp3 | [1.8.0-1](https://snapshot.debian.org/package/nghttp3/1.8.0-1/) | libnghttp3-9 |
| openldap | [2.6.10+dfsg-1](https://snapshot.debian.org/package/openldap/2.6.10%2Bdfsg-1/) | libldap2 |
| openssl | [3.5.7-1\~deb13u3](https://snapshot.debian.org/package/openssl/3.5.7-1%7Edeb13u3/) | libssl3t64, openssl, openssl-provider-legacy |
| p11-kit | [0.25.5-3](https://snapshot.debian.org/package/p11-kit/0.25.5-3/) | libp11-kit0 |
| pam | [1.7.0-5](https://snapshot.debian.org/package/pam/1.7.0-5/) | libpam-modules, libpam-modules-bin, libpam-runtime, libpam0g |
| pcre2 | [10.46-1\~deb13u3](https://snapshot.debian.org/package/pcre2/10.46-1%7Edeb13u3/) | libpcre2-8-0 |
| perl | [5.40.1-6+deb13u1](https://snapshot.debian.org/package/perl/5.40.1-6%2Bdeb13u1/) | perl-base |
| procps | [2:4.0.4-9](https://snapshot.debian.org/package/procps/2:4.0.4-9/) | libproc2-0, procps |
| rtmpdump | [2.4+20151223.gitfa8646d.1-2](https://snapshot.debian.org/package/rtmpdump/2.4%2B20151223.gitfa8646d.1-2/) | librtmp1 |
| rust-sequoia-sqv | [1.3.0-3](https://snapshot.debian.org/package/rust-sequoia-sqv/1.3.0-3/) | sqv |
| sed | [4.9-2+deb13u1](https://snapshot.debian.org/package/sed/4.9-2%2Bdeb13u1/) | sed |
| shadow | [1:4.17.4-2](https://snapshot.debian.org/package/shadow/1:4.17.4-2/) | login.defs, passwd |
| sqlite3 | [3.46.1-7+deb13u2](https://snapshot.debian.org/package/sqlite3/3.46.1-7%2Bdeb13u2/) | libsqlite3-0 |
| startpar | [0.66-1](https://snapshot.debian.org/package/startpar/0.66-1/) | startpar |
| sudo | [1.9.16p2-3+deb13u2](https://snapshot.debian.org/package/sudo/1.9.16p2-3%2Bdeb13u2/) | sudo |
| systemd | [257.13-1\~deb13u1](https://snapshot.debian.org/package/systemd/257.13-1%7Edeb13u1/) | libsystemd0, libudev1 |
| sysvinit | [3.14-4](https://snapshot.debian.org/package/sysvinit/3.14-4/) | sysv-rc, sysvinit-utils |
| tar | [1.35+dfsg-3.1](https://snapshot.debian.org/package/tar/1.35%2Bdfsg-3.1/) | tar |
| tmux | [3.5a-3](https://snapshot.debian.org/package/tmux/3.5a-3/) | tmux |
| tzdata | [2026f-0+deb13u1](https://snapshot.debian.org/package/tzdata/2026f-0%2Bdeb13u1/) | tzdata |
| unzip | [6.0-29+deb13u1](https://snapshot.debian.org/package/unzip/6.0-29%2Bdeb13u1/) | unzip |
| util-linux | [2.41.5-0+deb13u1](https://snapshot.debian.org/package/util-linux/2.41.5-0%2Bdeb13u1/) | bsdutils, libblkid1, liblastlog2-2, libmount1, libsmartcols1, libuuid1, login, mount, util-linux |
| vim | [2:9.1.1230-2+deb13u2](https://snapshot.debian.org/package/vim/2:9.1.1230-2%2Bdeb13u2/) | vim-common, vim-tiny |
| wget | [1.25.0-2](https://snapshot.debian.org/package/wget/1.25.0-2/) | wget |
| xcb-util | [0.4.1-1](https://snapshot.debian.org/package/xcb-util/0.4.1-1/) | libxcb-util1 |
| xcb-util-cursor | [0.1.5-1](https://snapshot.debian.org/package/xcb-util-cursor/0.1.5-1/) | libxcb-cursor0 |
| xcb-util-image | [0.4.0-2](https://snapshot.debian.org/package/xcb-util-image/0.4.0-2/) | libxcb-image0 |
| xcb-util-renderutil | [0.3.10-1](https://snapshot.debian.org/package/xcb-util-renderutil/0.3.10-1/) | libxcb-render-util0 |
| xxhash | [0.8.3-2](https://snapshot.debian.org/package/xxhash/0.8.3-2/) | libxxhash0 |
| xz-utils | [5.8.1-1+deb13u2](https://snapshot.debian.org/package/xz-utils/5.8.1-1%2Bdeb13u2/) | liblzma5, xz-utils |
| zlib | [1:1.3.dfsg+really1.3.1-1+deb13u1](https://snapshot.debian.org/package/zlib/1:1.3.dfsg%2Breally1.3.1-1%2Bdeb13u1/) | zlib1g |
