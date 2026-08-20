const apiKey = process.env.NVIDIA_API_KEY;

console.log("Iniciando teste...");

const response = await fetch(
  "https://integrate.api.nvidia.com/v1/chat/completions",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "nvidia/nemotron-3-super-120b-a12b",
      messages: [
        {
          role: "user",
          content: "Reply only with: NVIDIA OK",
        },
      ],
      stream: false,
    }),
    signal: AbortSignal.timeout(30000),
  },
);

console.log("HTTP:", response.status);
console.log(await response.text());
