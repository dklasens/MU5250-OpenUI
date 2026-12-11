#!/bin/bash
set -e
umask 077
ROOT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cd "$ROOT_DIR"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# ── Colors ───────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()  { echo -e "${CYAN}[*]${NC} $1"; }
ok()    { echo -e "${GREEN}[+]${NC} $1"; }
warn()  { echo -e "${YELLOW}[!]${NC} $1"; }
fail()  { echo -e "${RED}[-]${NC} $1" >&2; exit 1; }

# Keep credentials out of command history and the process list.
if [ "$#" -gt 0 ]; then
    echo 'Usage: bash setup.sh  (use hidden prompts, never password arguments)'
    if [ "$1" = "--help" ]; then exit 0; fi
    exit 1
fi
if [ "${ZTE_DRY_RUN:-0}" = 1 ]; then
    info "Check only. No modem changes will be made."
else
    info "Setup installs the agent and helper, configures key-only SSH and disables automatic firmware updates."
    info "For a locked modem, join its Wi-Fi and connect a USB data cable. Expect a reboot."
fi

GATEWAY="${ZTE_GATEWAY:-192.168.0.1}"
SSH_PORT=2222
TARGET=aarch64-unknown-linux-musl
BINARY=target/$TARGET/release/zte-agent
ESIM_HELPER=target/$TARGET/release/zte-esim
# ── Binary source menu ──────────────────────────────────────────────
# Both options install this repo's agent. Option 1 downloads the pre-built
# binary from this repo's GitHub releases (no dev tools needed); option 2
# builds from source and stays the default so the binary is always auditable
# and installable even when the release download is unreachable.
echo ""
echo -e "${CYAN}How would you like to get the agent and helper?${NC}"
if [ -n "${ZTE_BUNDLE_PATH:-}" ]; then
    echo "  1) Use the selected offline bundle"
else
    echo "  1) Download the matching release from GitHub (no Rust needed)"
fi
echo "  2) Build from source (recommended — auditable; requires Rust toolchain)"
echo ""
echo -n "Choice [2]: "
read -r BUILD_CHOICE
BUILD_CHOICE="${BUILD_CHOICE:-2}"

if [ "$BUILD_CHOICE" != "1" ] && [ "$BUILD_CHOICE" != "2" ]; then
    fail "Invalid choice. Enter 1 or 2."
fi

# ── Step 0: Prerequisites ───────────────────────────────────────────
info "Checking prerequisites..."

OS="$(uname -s)"
HAS_BREW=false
HAS_APT=false
command -v brew >/dev/null 2>&1 && HAS_BREW=true
command -v apt-get >/dev/null 2>&1 && HAS_APT=true

# Cross-compiler tool varies by platform
if [ "$OS" = "Darwin" ]; then
    CROSS_CC="aarch64-linux-musl-gcc"
else
    CROSS_CC="aarch64-linux-gnu-gcc"
fi

# Dependency table: cmd | brew_pkg | apt_pkg | custom_install
# Build path needs all deps; download path only needs curl, python3, adb
if [ "$BUILD_CHOICE" = "1" ]; then
    DEPS=(
        "curl|curl|curl|"
        "python3|python3|python3|"
        "adb|android-platform-tools|android-tools-adb|"
        "openssl|openssl|openssl|"
    )
else
    DEPS=(
        "curl|curl|curl|"
        "python3|python3|python3|"
        "adb|android-platform-tools|android-tools-adb|"
        "openssl|openssl|openssl|"
        "cargo|||curl --proto =https --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y"
        "$CROSS_CC|filosottile/musl-cross/musl-cross|gcc-aarch64-linux-gnu musl-tools|"
    )
fi

DEPS+=("ssh||openssh-client|")
MISSING_CMDS=()
MISSING_INSTALLS=()
ALL_OK=true

# Returns 0 if every missing tool has a resolved install command
all_have_installers() {
    for i in "${!MISSING_CMDS[@]}"; do
        [ -z "${MISSING_INSTALLS[$i]}" ] && return 1
    done
    return 0
}

for entry in "${DEPS[@]}"; do
    IFS='|' read -r cmd brew_pkg apt_pkg custom <<< "$entry"
    if command -v "$cmd" >/dev/null 2>&1; then
        echo -e "  ${GREEN}✓${NC} $cmd"
    else
        echo -e "  ${RED}✗${NC} $cmd"
        ALL_OK=false
        MISSING_CMDS+=("$cmd")

        # Determine install command
        install_cmd=""
        if [ -n "$custom" ]; then
            install_cmd="$custom"
        elif [ "$OS" = "Darwin" ] && [ "$HAS_BREW" = true ] && [ -n "$brew_pkg" ]; then
            install_cmd="brew install $brew_pkg"
        elif [ "$OS" != "Darwin" ] && [ "$HAS_APT" = true ] && [ -n "$apt_pkg" ]; then
            install_cmd="sudo apt-get install -y $apt_pkg"
        fi
        MISSING_INSTALLS+=("$install_cmd")
    fi
done


if [ "$ALL_OK" = false ]; then
    # On macOS without brew, offer to install it first
    if [ "$OS" = "Darwin" ] && [ "$HAS_BREW" = false ]; then
        echo ""
        warn "Homebrew not found. It's needed to install dependencies on macOS."
        echo -e "${CYAN}Install Homebrew now? (y/N)${NC}"
        read -r INSTALL_BREW
        if [ "$INSTALL_BREW" = "y" ] || [ "$INSTALL_BREW" = "Y" ]; then
            /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
            # Source brew shellenv for current session
            if [ -x /opt/homebrew/bin/brew ]; then
                eval "$(/opt/homebrew/bin/brew shellenv)"
            elif [ -x /usr/local/bin/brew ]; then
                eval "$(/usr/local/bin/brew shellenv)"
            fi
            HAS_BREW=true
            # Re-evaluate install commands now that brew is available
            for i in "${!MISSING_CMDS[@]}"; do
                if [ -z "${MISSING_INSTALLS[$i]}" ]; then
                    for entry in "${DEPS[@]}"; do
                        IFS='|' read -r cmd brew_pkg _ _ <<< "$entry"
                        if [ "$cmd" = "${MISSING_CMDS[$i]}" ] && [ -n "$brew_pkg" ]; then
                            MISSING_INSTALLS[$i]="brew install $brew_pkg"
                            break
                        fi
                    done
                fi
            done
        else
            fail "Homebrew is required on macOS. Install it from https://brew.sh"
        fi
    fi

    if ! all_have_installers; then
        echo ""
        echo "Cannot auto-install all dependencies. Please install manually:"
        for i in "${!MISSING_CMDS[@]}"; do
            if [ -z "${MISSING_INSTALLS[$i]}" ]; then
                echo "  ${MISSING_CMDS[$i]} — no auto-install available for this platform"
            fi
        done
        exit 1
    fi

    echo ""
    echo "The following will be installed:"
    for i in "${!MISSING_CMDS[@]}"; do
        echo "  ${MISSING_CMDS[$i]}  →  ${MISSING_INSTALLS[$i]}"
    done
    echo ""
    echo -e "${CYAN}Install all missing dependencies now? (y/N)${NC}"
    read -r DO_INSTALL
    if [ "$DO_INSTALL" != "y" ] && [ "$DO_INSTALL" != "Y" ]; then
        fail "Missing dependencies: ${MISSING_CMDS[*]}. Install them and re-run."
    fi

    for i in "${!MISSING_CMDS[@]}"; do
        info "Installing ${MISSING_CMDS[$i]}..."
        if ! eval "${MISSING_INSTALLS[$i]}"; then
            fail "Failed to install ${MISSING_CMDS[$i]}."
        fi
        # Source cargo env if we just installed rustup
        if [ "${MISSING_CMDS[$i]}" = "cargo" ] && [ -f "$HOME/.cargo/env" ]; then
            # shellcheck disable=SC1091
            source "$HOME/.cargo/env"
        fi
        if command -v "${MISSING_CMDS[$i]}" >/dev/null 2>&1; then
            ok "${MISSING_CMDS[$i]} installed."
        else
            fail "Failed to install ${MISSING_CMDS[$i]}."
        fi
    done
fi

# Ensure Rust cross-compilation target is installed (build path only)
if [ "$BUILD_CHOICE" = "2" ]; then
    if ! rustup target list --installed 2>/dev/null | grep -q aarch64-unknown-linux-musl; then
        info "Adding Rust cross-compilation target..."
        rustup target add aarch64-unknown-linux-musl
    fi
fi
ok "All prerequisites found."

AGENT_PASSWORD="${ZTE_AGENT_PASSWORD:-}"
if [ -z "$AGENT_PASSWORD" ]; then
    IFS= read -rsp 'Dashboard password (also used for API access): ' AGENT_PASSWORD; echo
    IFS= read -rsp 'Confirm dashboard password: ' CONFIRM_PASSWORD; echo
    [ "$AGENT_PASSWORD" = "$CONFIRM_PASSWORD" ] || fail 'Passwords do not match.'
    unset CONFIRM_PASSWORD
fi
[ -n "$AGENT_PASSWORD" ] || fail 'Dashboard password cannot be empty.'
if [ -z "${ZTE_AGENT_PIN+x}" ]; then
    IFS= read -rsp 'Dashboard PIN (six digits, blank disables PIN): ' ZTE_AGENT_PIN; echo
fi
if [ -n "$ZTE_AGENT_PIN" ] && ! [[ "$ZTE_AGENT_PIN" =~ ^[0-9]{6}$ ]]; then
    fail "Use exactly six digits for the dashboard PIN or leave it blank."
fi

# Validate credentials before any unlock or deployment write.
ZTE_AGENT_PIN="$ZTE_AGENT_PIN" ZTE_AGENT_PASSWORD="$AGENT_PASSWORD" python3 -c 'import importlib.util,os; s=importlib.util.spec_from_file_location("startup", "scripts/render-agent-startup.py"); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); m.render(os.environ["ZTE_AGENT_PASSWORD"],os.environ.get("ZTE_AGENT_PIN", ""))'
PREPARE=(python3 scripts/deploy-components.py --prepare-only --bundle-output "$WORK/packages")
if [ -n "${ZTE_BUNDLE_PATH:-}" ]; then PREPARE+=(--bundle "$ZTE_BUNDLE_PATH"); fi
if [ "$BUILD_CHOICE" = 1 ]; then
    # Do not overwrite Cargo's release outputs, even for a dry run.
    BINARY="$WORK/zte-agent"
    ESIM_HELPER="$WORK/zte-esim"
    PREPARE+=(--release-agent "$BINARY" --release-esim-helper "$ESIM_HELPER")
else
    cargo build --locked --release --target "$TARGET" -p zte-agent -p zte-esim
fi
"${PREPARE[@]}"

# Probe transports without accepting an arbitrary TCP listener as a modem.
# deploy-components verifies model, firmware, architecture, uid and fingerprint.
EXTRA=()
SSH=(ssh -p "$SSH_PORT" -o BatchMode=yes -o StrictHostKeyChecking=accept-new
     -o "UserKnownHostsFile=$HOME/.ssh/known_hosts.d/zte" -o ConnectTimeout=5 "root@$GATEWAY")
mkdir -p "$HOME/.ssh/known_hosts.d"
if "${SSH[@]}" true >/dev/null 2>&1; then
    ok "SSH is reachable. Device identity will be verified before writes."
elif adb devices 2>/dev/null | grep -q 'device$'; then
    EXTRA+=(--auto-adb)
else
    ROUTER_PASSWORD="${ROUTER_PW:-}"
    if [ -z "$ROUTER_PASSWORD" ]; then
        IFS= read -rsp 'Router admin password for the stock modem page: ' ROUTER_PASSWORD; echo
    fi
    [ -n "$ROUTER_PASSWORD" ] || fail 'Router password cannot be empty.'
    SUFFIX="${ZTE_BACKUP_SUFFIX:-}"
    if [ -z "$SUFFIX" ]; then
        info 'Find the suffix for your firmware in the discussion linked from installer/README.md.'
        IFS= read -rsp 'Backup-key suffix: ' SUFFIX; echo
    fi
    [ -n "$SUFFIX" ] || fail 'Backup-key suffix cannot be empty.'
    ROUTER_PW="$ROUTER_PASSWORD" ZTE_BACKUP_SUFFIX="$SUFFIX" \
        python3 scripts/zunlock.py --gw "$GATEWAY" --dry-run --keep-work "$WORK/unlock"
    if [ "${ZTE_DRY_RUN:-0}" = 1 ]; then
        ok 'Unlock dry run completed. Device deployment/storage checks require ADB or SSH and have not run.'
        exit 0
    fi
    ROUTER_PW="$ROUTER_PASSWORD" ZTE_BACKUP_SUFFIX="$SUFFIX" \
        python3 scripts/zunlock.py --gw "$GATEWAY" --keep-work "$WORK/unlock"
    info 'Waiting up to three minutes for ADB…'
    python3 -c 'import subprocess; subprocess.run(["adb", "wait-for-device"], timeout=180, check=True)'
    EXTRA+=(--auto-adb --identity-file "$WORK/unlock/identity.json")
fi
if [ "${ZTE_DRY_RUN:-0}" = 1 ]; then EXTRA+=(--dry-run); fi
ZTE_AGENT_PIN="$ZTE_AGENT_PIN" ZTE_AGENT_PASSWORD="$AGENT_PASSWORD" python3 scripts/deploy-components.py \
    --agent "$BINARY" --esim-helper "$ESIM_HELPER" --harden --bundle "$WORK/packages" --gateway "$GATEWAY" "${EXTRA[@]}"
if [ "${ZTE_DRY_RUN:-0}" = 1 ]; then
    ok 'Checks passed. No installation was performed.'
else
    ok 'Agent and key-only SSH verified. Run bash deploy-dashboard.sh to install the dashboard.'
fi
