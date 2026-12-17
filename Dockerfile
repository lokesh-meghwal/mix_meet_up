# Node.js 22 ka lightweight official image use karein
FROM node:22-alpine

# Container ke andar working directory set karein
WORKDIR /usr/src/app

# Pehle sirf package files copy karein (taaki Docker build cache fast rahe)
COPY package*.json ./

# Production dependencies install karein
RUN npm install --omit=dev

# Ab baki saara backend code copy karein
COPY . .

# Zoho Catalyst default port expose karein
EXPOSE 9000

# App start karne ki command
CMD ["node", "app.js"]
