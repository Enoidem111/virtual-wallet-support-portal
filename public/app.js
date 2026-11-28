const $ = (s) => document.querySelector(s);
$("#year").textContent = new Date().getFullYear();

const form = $("#inquiry-form");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = form.querySelector("button[type=submit]");
  const message = $("#form-message");
  button.disabled = true;
  button.querySelector("span").textContent = "Sending...";
  message.className = "form-message";
  message.textContent = "";
  const payload = Object.fromEntries(new FormData(form).entries());
  try {
    const response = await fetch("/api/inquiries", {
      method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Submission failed.");
    form.reset();
    message.textContent = `Your inquiry has been received. Reference: ${data.reference}.`;
  } catch (error) {
    message.className = "form-message error";
    message.textContent = error.message;
  } finally {
    button.disabled = false;
    button.querySelector("span").textContent = "Send inquiry";
  }
});

