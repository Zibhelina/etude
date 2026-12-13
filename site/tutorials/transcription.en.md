**Desktop preview.** This walkthrough uses a locally installed preview of Etude. Your release may not have the recording controls yet.

In **Notes**, open the page where you want to keep the lecture. Here we’re using **Weather and climate**, with *Lecture 4 · Water in the atmosphere* on the first line. Leave a blank line underneath for questions. Etude adds the recording, transcript, and notes below what you write.

### Before you record

Get permission to record and check who can see the page. Use a browser with microphone access on HTTPS or localhost. For this walkthrough you need two things: a speech model to transcribe the recording and a chat model to organize the transcript into notes.

This example uses a synthetic lecture, Whisper for transcription and Qwen for the notes. Both models run on the same computer. If you choose remote providers, the speech provider receives the audio and the chat provider receives the transcript. Check their privacy terms and fees first.

### Record the lecture

1. In the top right of the page, click the arrow beside the microphone to open **Recording options**.
2. Check **Transcription model**. If you haven’t set one up, click it and choose a provider. For a local Whisper server, choose **Local** → **Local: OpenAI-compatible server**, enter the **Endpoint URL (localhost)** and **Model name** your server uses, then click **Use model**. Reopen **Recording options**.
3. Leave **Full transcript** checked and turn on **Lecture notes**. Etude always keeps the original audio. If you only want the transcript and audio, leave **Lecture notes** and **Etudim visuals** off.
4. Click the arrow again to close the menu. Click the microphone (**Start transcribing**) and allow microphone access if prompted. The timer at the bottom shows that recording has started.
5. Click in the page and type a question as you listen. For example: *How do clouds form?*
6. Click **Stop** when the lecture ends. Keep Etude open while it saves the audio, transcribes the recording, and organizes the notes. Transcription starts after you stop, not while you speak.

### Check the notes

Your question stays above the audio player. Click the arrow beside **Transcript** to see the wording behind the bullet points. Click **Play audio** to check a term or detail against the recording before you study from it.
