const chatLog = document.getElementById('chat-log');
const chatInput = document.getElementById('chat-input');

export function setupChat(sendChat) {
  chatInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && chatInput.value.trim() !== '') {
      sendChat(chatInput.value.trim());
      chatInput.value = '';
    }
  });
}

// Function to add a message to the chat log
export function addChatMessage(message) {
  const messageElement = document.createElement('div');
  messageElement.textContent = `${message.username}: ${message.message}`;
  chatLog.appendChild(messageElement);

  // Scroll to the bottom of the chat log
  chatLog.scrollTop = chatLog.scrollHeight;
}
