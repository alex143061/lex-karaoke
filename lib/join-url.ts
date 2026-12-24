import { networkInterfaces } from 'node:os';

const loopback = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$/i;

/** First private IPv4 address on this machine, preferring typical home Wi-Fi ranges. */
function detectLanAddress() {
  const wifi: string[] = [];
  const candidates: string[] = [];
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|docker|vboxnet|utun|tailscale/i.test(name)) continue;
    for (const address of addresses || []) {
      if (address.family !== 'IPv4' || address.internal) continue;
      // 192.168.56.x is VirtualBox's host-only network (often named just "Ethernet 2" on Windows).
      if (address.address.startsWith('192.168.56.')) continue;
      (/wi-?fi|wlan|wireless/i.test(name) ? wifi : candidates).push(address.address);
    }
  }
  if (wifi.length) return wifi[0];
  return candidates.find((ip) => ip.startsWith('192.168.'))
    || candidates.find((ip) => ip.startsWith('10.'))
    || candidates.find((ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip))
    || '';
}

/**
 * Builds the link guests open from the QR code. If the host opened the app on localhost,
 * a phone could never reach that address, so swap in LAN_HOST or the detected LAN IP.
 */
export function buildJoinUrl(requestUrl: string, sessionId: string) {
  const url = new URL(requestUrl);
  if (loopback.test(url.hostname)) {
    const lanHost = process.env.LAN_HOST?.trim() || detectLanAddress();
    if (lanHost) url.hostname = lanHost;
  }
  return `${url.origin}/join/${sessionId}`;
}
