// Which microphone dictation records from. Pure; the overlay page loads it as a plain script and
// electron/micpick.test.cjs runs the same file.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.micpick = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  /** The next real audio input that was not tried yet; the system aliases 'default' and 'communications' repeat another one. */
  function nextDevice(devices, tried) {
    const seen = new Set(tried);
    return (
      devices.find((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && !seen.has(d.deviceId)) || null
    );
  }

  // Bluetooth headsets record in their low-quality call mode (and play worse while they record): AirPods, earbuds,
  // Windows' "Hands-Free" inputs. A wired or USB headset is not in it: its microphone is fine.
  const WIRELESS = /airpods|bluetooth|hands-?free|buds\b|beats|\bbt\b/i;
  const BUILT_IN = /built-?in|internal|macbook|microphone array|(^|\W)mic(rophone)? array/i;

  /** The input to record from instead of the system's default, or null for the default. Like Wispr Flow: when the
   *  default input is a Bluetooth headset, the computer's own microphone (else any wired one) hears better. Labels
   *  are empty before the microphone permission: then the default. */
  function preferredDevice(devices) {
    const inputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'communications');
    const real = inputs.filter((d) => d.deviceId !== 'default');
    const def = inputs.find((d) => d.deviceId === 'default') || real[0];
    if (!def || !WIRELESS.test(def.label || '')) return null;
    const wired = real.filter((d) => d.label && !WIRELESS.test(d.label));
    return wired.find((d) => BUILT_IN.test(d.label)) || wired[0] || null;
  }

  /** Whether an input is a Bluetooth headset (its label). */
  const wireless = (d) => !!d && WIRELESS.test(d.label || '');

  return { nextDevice, preferredDevice, wireless };
});
