require('dotenv').config();
const express = require('express'); // <-- FIXED THIS LINE
const path = require('path');
const { GoogleGenerativeAI } = require('@google/generative-ai');

// --- STEALTH FIX CHANGES ---
const puppeteer = require('puppeteer-extra'); 
const StealthPlugin = require('puppeteer-extra-plugin-stealth'); 
puppeteer.use(StealthPlugin()); 
// --------------------------

const app = express();
const PORT = process.env.PORT || 3000;

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");

app.use(express.static(path.join(__dirname, '.')));
app.use(express.json());

async function captureScreenshot(url) {
    let finalUrl = url;
    if (!/^https?:\/\//i.test(finalUrl)) {
        finalUrl = 'https://' + finalUrl;
    }

    let browser = null;
    try {
        browser = await puppeteer.launch({
            // --- UPDATED FOR "HUMAN" TEST ---
            headless: false, // <-- CHANGED: This makes the browser VISIBLE
            ignoreHTTPSErrors: true, 
            args: [
                '--no-sandbox', 
                '--disable-setuid-sandbox',
                '--window-size=1920,1080', // <-- NEW: Set a standard human window size
                '--disable-infobars' // <-- NEW: Disables "Chrome is being controlled" bar
            ]
            // ------------------------------------
        });
        const page = await browser.newPage();
        
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'); 

        await page.setViewport({ width: 1920, height: 1080 });
        
        await page.goto(finalUrl, { 
            waitUntil: 'domcontentloaded', 
            timeout: 60000 
        });
        
        // Wait for the page to settle
        await new Promise(resolve => setTimeout(resolve, 2000)); // Increased to 2 seconds

        return await page.screenshot({ type: 'png', fullPage: false });
    } finally {
        if (browser) await browser.close();
    }
}

// Endpoint 1: Download Screenshot
app.get('/api/screenshot', async (req, res) => {
    const targetUrl = req.query.url;
    if (!targetUrl) return res.status(400).json({ error: 'URL required' });

    try {
        const screenshotBuffer = await captureScreenshot(targetUrl);
        res.set('Content-Type', 'image/png');
        res.set('Content-Disposition', `attachment; filename="screenshot-${Date.now()}.png"`);
        res.send(screenshotBuffer);
    } catch (error) {
        console.error('Screenshot Error:', error);
        res.status(500).json({ error: error.message || 'Failed to capture screenshot' });
    }
});

// Endpoint 2: Gemini AI Analysis
app.post('/api/analyze', async (req, res) => {
    const { url, type } = req.body;
    
    if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({ error: 'Server missing API Key. Please set GEMINI_API_KEY in .env file.' });
    }

    try {
        const screenshotBuffer = await captureScreenshot(url);
        const imagePart = {
            inlineData: {
                data: screenshotBuffer.toString('base64'),
                mimeType: "image/png"
            },
        };

        let prompt = "";
        if (type === 'ux') {
            prompt = "You are a Senior UI/UX Designer. Look at this website screenshot. Provide a critique: List 3 specific things they are doing well, and 3 specific actionable improvements they could make to improve user experience or conversion rates. Be professional but concise.";
        } else if (type === 'social') {
            prompt = "You are a Social Media Manager. Look at this website screenshot. Write a catchy, engaging LinkedIn post to announce or promote this website. Include relevant emojis and 3-4 hashtags. Keep it under 280 characters.";
        } else {
            prompt = "What is this website about?";
        }

        const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });
        const result = await model.generateContent([prompt, imagePart]);
        const response = await result.response;
        const text = response.text();

        res.json({ result: text });

    } catch (error)
    {
        console.error('AI Error:', error);
        res.status(500).json({ error: error.message || 'AI analysis failed' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
    console.log(`\n🚀 SnapSaaS Server running at http://localhost:${PORT}`);
});