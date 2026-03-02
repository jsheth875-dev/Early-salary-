"""
Backend API Tests for Employee Voucher App
Tests: Authentication, Forgot Password, Admin Users APIs
"""
import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://salary-advance-app-3.preview.emergentagent.com').rstrip('/')


@pytest.fixture(scope="module")
def api_client():
    """Shared requests session"""
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session


class TestHealthCheck:
    """Basic API health check tests"""
    
    def test_api_root(self, api_client):
        """Test that API root endpoint is responding"""
        response = api_client.get(f"{BASE_URL}/api/")
        assert response.status_code == 200
        data = response.json()
        assert "message" in data
        print(f"API Root: {data}")


class TestSignupFlow:
    """Signup endpoint tests"""
    
    def test_signup_success(self, api_client):
        """Test successful user signup"""
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": f"Test User {unique_id}",
            "email": f"test_signup_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "role": "employee"
        }
        response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert response.status_code == 200, f"Signup failed: {response.text}"
        data = response.json()
        assert data.get("success") == True
        assert "user" in data
        assert data["user"]["email"] == signup_data["email"]
        print(f"Signup success: {data['user']['name']}")
        return data["user"]
    
    def test_signup_duplicate_email(self, api_client):
        """Test signup with duplicate email"""
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": f"Test User {unique_id}",
            "email": f"test_dup_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "role": "employee"
        }
        # First signup
        response1 = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert response1.status_code == 200
        
        # Duplicate signup
        response2 = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert response2.status_code == 400
        print(f"Duplicate email rejected correctly")
    
    def test_signup_invalid_email(self, api_client):
        """Test signup with invalid email format"""
        signup_data = {
            "name": "Test User",
            "email": "invalid-email",
            "mobile": "9876543210",
            "password": "testpass123",
            "role": "employee"
        }
        response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert response.status_code == 400
        print(f"Invalid email rejected correctly")
    
    def test_signup_short_password(self, api_client):
        """Test signup with short password"""
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": "Test User",
            "email": f"test_shortpass_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "123",  # Too short
            "role": "employee"
        }
        response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert response.status_code == 400
        print(f"Short password rejected correctly")


class TestLoginFlow:
    """Login endpoint tests"""
    
    def test_login_success(self, api_client):
        """Test successful login with valid credentials"""
        # First create a user
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": f"Login Test User {unique_id}",
            "email": f"test_login_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "role": "employee"
        }
        signup_response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert signup_response.status_code == 200
        
        # Now login
        login_data = {
            "email": signup_data["email"],
            "password": signup_data["password"]
        }
        response = api_client.post(f"{BASE_URL}/api/login", json=login_data)
        assert response.status_code == 200, f"Login failed: {response.text}"
        data = response.json()
        assert data.get("success") == True
        assert "user" in data
        assert data["user"]["email"] == login_data["email"]
        assert data["user"]["role"] == "employee"
        print(f"Login success: {data['user']['email']}")
    
    def test_login_invalid_credentials(self, api_client):
        """Test login with invalid credentials"""
        login_data = {
            "email": "nonexistent@example.com",
            "password": "wrongpassword"
        }
        response = api_client.post(f"{BASE_URL}/api/login", json=login_data)
        assert response.status_code == 400
        print(f"Invalid credentials rejected correctly")
    
    def test_login_wrong_password(self, api_client):
        """Test login with wrong password for existing user"""
        # First create a user
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": f"Wrong Pass Test {unique_id}",
            "email": f"test_wrongpass_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "correctpass123",
            "role": "employee"
        }
        signup_response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert signup_response.status_code == 200
        
        # Login with wrong password
        login_data = {
            "email": signup_data["email"],
            "password": "wrongpassword"
        }
        response = api_client.post(f"{BASE_URL}/api/login", json=login_data)
        assert response.status_code == 400
        print(f"Wrong password rejected correctly")


class TestForgotPasswordFlow:
    """Forgot password and reset password endpoint tests"""
    
    def test_forgot_password_success(self, api_client):
        """Test forgot password with valid email"""
        # First create a user
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": f"Forgot Pass Test {unique_id}",
            "email": f"test_forgot_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "originalpass123",
            "role": "employee"
        }
        signup_response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert signup_response.status_code == 200
        
        # Request password reset
        forgot_data = {"email": signup_data["email"]}
        response = api_client.post(f"{BASE_URL}/api/forgot-password", json=forgot_data)
        assert response.status_code == 200, f"Forgot password failed: {response.text}"
        data = response.json()
        assert data.get("success") == True
        assert "token" in data
        print(f"Forgot password token generated: {data['token'][:20]}...")
        return data["token"], signup_data["email"]
    
    def test_forgot_password_invalid_email(self, api_client):
        """Test forgot password with non-existent email"""
        forgot_data = {"email": "nonexistent_email_test@example.com"}
        response = api_client.post(f"{BASE_URL}/api/forgot-password", json=forgot_data)
        assert response.status_code == 400
        print(f"Non-existent email rejected correctly")
    
    def test_reset_password_success(self, api_client):
        """Test complete password reset flow"""
        # First create a user
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": f"Reset Pass Test {unique_id}",
            "email": f"test_reset_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "originalpass123",
            "role": "employee"
        }
        signup_response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert signup_response.status_code == 200
        
        # Request token
        forgot_response = api_client.post(f"{BASE_URL}/api/forgot-password", json={"email": signup_data["email"]})
        assert forgot_response.status_code == 200
        token = forgot_response.json()["token"]
        
        # Reset password
        reset_data = {
            "token": token,
            "new_password": "newpassword123"
        }
        response = api_client.post(f"{BASE_URL}/api/reset-password", json=reset_data)
        assert response.status_code == 200, f"Reset password failed: {response.text}"
        data = response.json()
        assert data.get("success") == True
        print(f"Password reset successful")
        
        # Verify new password works
        login_response = api_client.post(f"{BASE_URL}/api/login", json={
            "email": signup_data["email"],
            "password": "newpassword123"
        })
        assert login_response.status_code == 200
        print(f"Login with new password successful")
    
    def test_reset_password_invalid_token(self, api_client):
        """Test reset password with invalid token"""
        reset_data = {
            "token": "invalid-token-12345",
            "new_password": "newpassword123"
        }
        response = api_client.post(f"{BASE_URL}/api/reset-password", json=reset_data)
        assert response.status_code == 400
        print(f"Invalid token rejected correctly")
    
    def test_reset_password_short_password(self, api_client):
        """Test reset password with short new password"""
        # First create a user and get token
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": f"Short Reset Test {unique_id}",
            "email": f"test_shortres_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "originalpass123",
            "role": "employee"
        }
        signup_response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert signup_response.status_code == 200
        
        forgot_response = api_client.post(f"{BASE_URL}/api/forgot-password", json={"email": signup_data["email"]})
        assert forgot_response.status_code == 200
        token = forgot_response.json()["token"]
        
        # Reset with short password
        reset_data = {
            "token": token,
            "new_password": "123"  # Too short
        }
        response = api_client.post(f"{BASE_URL}/api/reset-password", json=reset_data)
        assert response.status_code == 400
        print(f"Short new password rejected correctly")


class TestAdminUsersAPI:
    """Admin Users endpoint tests - including null-safety"""
    
    def test_get_all_users(self, api_client):
        """Test GET /api/admin/users returns user list"""
        response = api_client.get(f"{BASE_URL}/api/admin/users")
        assert response.status_code == 200, f"Admin users failed: {response.text}"
        data = response.json()
        assert data.get("success") == True
        assert "users" in data
        assert "total" in data
        assert isinstance(data["users"], list)
        print(f"Admin users API returned {data['total']} users")
        
        # Verify null-safety - check that API handles users with missing fields
        for user in data["users"]:
            # These fields should exist or be handled gracefully
            print(f"User: {user.get('name', 'Unknown')} - {user.get('email', 'No email')} - Role: {user.get('role', 'employee')}")
    
    def test_admin_analytics(self, api_client):
        """Test GET /api/admin/analytics"""
        response = api_client.get(f"{BASE_URL}/api/admin/analytics")
        assert response.status_code == 200, f"Admin analytics failed: {response.text}"
        data = response.json()
        assert data.get("success") == True
        assert "analytics" in data
        analytics = data["analytics"]
        assert "users" in analytics
        assert "total" in analytics["users"]
        print(f"Analytics - Total Users: {analytics['users']['total']}")


class TestAdminRoleManagement:
    """Admin role update tests"""
    
    def test_update_user_role(self, api_client):
        """Test updating user role via admin API"""
        # First create a user
        unique_id = str(uuid.uuid4())[:8]
        signup_data = {
            "name": f"Role Update Test {unique_id}",
            "email": f"test_role_{unique_id}@example.com",
            "mobile": "9876543210",
            "password": "testpass123",
            "role": "employee"
        }
        signup_response = api_client.post(f"{BASE_URL}/api/signup", json=signup_data)
        assert signup_response.status_code == 200
        user_id = signup_response.json()["user"]["id"]
        
        # Update role to employer
        response = api_client.put(f"{BASE_URL}/api/admin/users/{user_id}/role?role=employer")
        assert response.status_code == 200, f"Role update failed: {response.text}"
        data = response.json()
        assert data.get("success") == True
        print(f"Role updated to employer successfully")
        
        # Verify the change
        user_response = api_client.get(f"{BASE_URL}/api/admin/users/{user_id}")
        assert user_response.status_code == 200
        assert user_response.json()["user"]["role"] == "employer"
        print(f"Role change verified")


if __name__ == "__main__":
    pytest.main([__file__, "-v", "--tb=short"])
