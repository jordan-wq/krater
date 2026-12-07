// Network status: /status. The readings are drawn by ../../live/views.js.

export function renderNetworkStatusView() {
  return `
      <div class="space-y-6">
        <div>
          <h1 class="font-display text-4xl sm:text-5xl font-normal text-parchment">Network <em class="italic">status</em></h1>
          <p class="text-sm text-ash mt-1">Which recent ten-minute periods have a price reading on-chain. Launches and eruptions wait when there are too few.</p>
        </div>
        <div data-live="recorders"></div>
      </div>
    `;
}
