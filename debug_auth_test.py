#!/usr/bin/env python3

import requests
import json
import uuid
from datetime import datetime

BASE_URL = "https://salary-advance-app-4.preview.emergentagent.com/api"

def test_with_fresh_data():
    """Test authentication with completely fresh data"""
    
    print("=== DEBUGGING AUTHENTICATION SYSTEM ===")
    print(f"Backend URL: {BASE_URL}")
    print(f"Test started at: {datetime.now()}")
    print()
    
    # Generate unique test data
    unique_id = str(uuid.uuid4())[:8]
    test_user = {
        "name": f"Fresh User {unique_id}",
        "email": f"fresh{unique_id}@example.com", 
        "mobile": f"98765{unique_id[:5]}",  # Ensure 10 digits
        "password": "fresh123"
    }
    
    print(f"Testing with fresh user data: {json.dumps(test_user, indent=2)}")
    print()
    
    # Test 1: Fresh signup
    print("1. Testing fresh signup...")
    try:
        response = requests.post(f"{BASE_URL}/signup", json=test_user, timeout=10)
        print(f"Status: {response.status_code}")
        print(f"Response: {response.text}")
        
        if response.status_code == 200:
            signup_data = response.json()
            if signup_data.get("success"):
                print("✅ Fresh signup successful")
                
                # Test 2: Login with fresh user
                print("\n2. Testing login with fresh user...")
                login_data = {"email": test_user["email"], "password": test_user["password"]}
                
                login_response = requests.post(f"{BASE_URL}/login", json=login_data, timeout=10)
                print(f"Status: {login_response.status_code}")
                print(f"Response: {login_response.text}")
                
                if login_response.status_code == 200:
                    print("✅ Fresh login successful")
                else:
                    print("❌ Fresh login failed")
                    
                # Test 3: Try duplicate signup
                print("\n3. Testing duplicate signup...")
                dup_response = requests.post(f"{BASE_URL}/signup", json=test_user, timeout=10)
                print(f"Status: {dup_response.status_code}")
                print(f"Response: {dup_response.text}")
                
                if dup_response.status_code == 400:
                    print("✅ Duplicate signup correctly rejected")
                else:
                    print("❌ Duplicate signup should have been rejected")
            else:
                print("❌ Signup response format incorrect")
        else:
            print(f"❌ Fresh signup failed: {response.text}")
            
    except Exception as e:
        print(f"❌ Test failed with error: {str(e)}")
    
    print("\n" + "="*50)

if __name__ == "__main__":
    test_with_fresh_data()